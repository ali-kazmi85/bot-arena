import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { arena1 } from '@bot-arena/contracts';
import type { EndReason, EventLog, Program } from '@bot-arena/contracts';
import { playMatch } from '@bot-arena/engine';
import { builtInBots, parseScript } from '@bot-arena/script';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { tournamentBots } from '../src/tournament-bots.ts';
import { dominant, marginOf, pairingRow, report, standings } from '../src/tournament-report.ts';
import {
  countMatch,
  describeInputs,
  emptyTally,
  isMirrored,
  playPairing,
  seedList,
  tournament,
} from '../src/tournament.ts';
import type { Pairing, Tally } from '../src/tournament.ts';
import { newFolder, runHere, times } from './helpers.ts';

function botNamed(name: string) {
  const bot = tournamentBots.find((other) => other.name === name);
  if (!bot) throw new Error(`There is no bot called ${name}.`);
  return bot;
}

function programOf({ text }: { text: string }): Program {
  const { program } = parseScript(text);
  if (!program) throw new Error('The script has errors.');
  return program;
}

describe('the bots', () => {
  it('are the built-in ones and at least five others, all different and without problems', () => {
    expect(tournamentBots.length).toBeGreaterThanOrEqual(8);
    expect(tournamentBots.slice(0, 3).map(({ text }) => text)).toEqual(
      builtInBots.map(({ text }) => text),
    );
    expect(new Set(tournamentBots.map(({ name }) => name)).size).toBe(tournamentBots.length);
    expect(new Set(tournamentBots.map(({ text }) => text)).size).toBe(tournamentBots.length);
    for (const { text } of tournamentBots) {
      expect(parseScript(text)).toMatchObject({ errors: [], warnings: [] });
    }
  });
});

describe('the command', () => {
  it('plays every pairing on the same 200 or more seeds', () => {
    const print = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    onTestFinished(() => {
      print.mockRestore();
    });
    const played = new Map<string, readonly string[]>();
    tournament([], (first, second, seeds) => {
      played.set([first.name, second.name].sort().join(), seeds);
      return { ...emptyTally(), matches: 1 };
    });
    const names = tournamentBots.map(({ name }) => name);
    const all = names.flatMap((a) => names.map((b) => [a, b].sort().join()));
    expect([...played.keys()].sort()).toEqual([...new Set(all)].sort());

    const lists = [...played.values()];
    expect(new Set(lists[0]).size).toBeGreaterThanOrEqual(200);
    for (const seeds of lists) expect(seeds).toEqual(lists[0]);
  });

  it('gives the same results each time', async () => {
    const first = await runHere(['tournament', '--seeds', '2'], newFolder());
    expect(first).toMatchObject({ status: 0, stderr: '' });
    expect(await runHere(['tournament', '--seeds', '2'], newFolder())).toEqual(first);
    const other = await runHere(['tournament', '--seeds', '2', '--seed', '00002a'], newFolder());
    expect(other.stdout).not.toBe(first.stdout);
  });
});

describe('a pairing', () => {
  // Those are from before energy broke ties, so it counts matches that engine 1.0.0 played.
  it('agrees with the results in issue #14, which came from other code', () => {
    const seeds = times(100, (index) => (index * 167_772).toString(16).padStart(6, '0'));
    const results = (first: string, second: string) => {
      const tally = emptyTally();
      const [one, two] = [programOf(botNamed(first)), programOf(botNamed(second))];
      for (const seed of seeds) {
        const play = (A: Program, B: Program) =>
          playMatch({ map: arena1, seed, scripts: { A, B } }, '1.0.0').log;
        countMatch(tally, play(one, two), 'A');
        countMatch(tally, play(two, one), 'B');
      }
      const { matches, wins, losses, turns } = tally;
      const draws = matches - wins - losses;
      // Now, energy decides some of the draws, and nothing else is different.
      const now = playPairing(botNamed(first), botNamed(second), seeds);
      // Both positions were played, and each gave the same counts.
      expect(now).toMatchObject({ matches: 200, turns, changedBySwap: 0 });
      const byEnergy = now.decidedOnEnergy + now.destroyedOnEnergy;
      expect(matches - now.wins - now.losses + byEnergy).toBe(draws);
      return [wins / 2, losses / 2, draws / 2, Math.round(turns / matches)];
    };
    expect(results('Charger', 'Sentry')).toEqual([26, 58, 16, 50]);
    expect(results('Charger', 'Hunter')).toEqual([17, 66, 17, 34]);
    expect(results('Hunter', 'Sentry')).toEqual([16, 32, 52, 108]);
  });

  it('of a bot with itself is played once a seed and always drawn', () => {
    const seeds = seedList('8f3a2c', 5);
    for (const bot of tournamentBots) {
      const { matches, wins, losses } = playPairing(bot, bot, seeds);
      expect({ matches, wins, losses }).toEqual({ matches: 5, wins: 0, losses: 0 });
    }
  });

  it('counts each way a match can end', () => {
    const logOf = (winner: 'A' | 'B' | null, reason: EndReason, hit = true) =>
      ({
        result: { winner, reason, turns: 7 },
        turns: [{ events: hit ? [{ type: 'hit', bot: 'A', health: 2 }] : [] }],
      }) as unknown as EventLog;
    const counted = (log: EventLog, firstIs: 'A' | 'B' = 'A') => {
      const tally = emptyTally();
      countMatch(tally, log, firstIs);
      return tally;
    };
    const one = { ...emptyTally(), matches: 1, turns: 7 };
    expect(counted(logOf('A', 'destroyed'))).toEqual({ ...one, wins: 1 });
    expect(counted(logOf('A', 'destroyed'), 'B')).toEqual({ ...one, losses: 1 });
    expect(counted(logOf('B', 'turn-limit'))).toEqual({ ...one, losses: 1, decidedOnHealth: 1 });
    expect(counted(logOf('B', 'turn-limit-energy'))).toEqual({
      ...{ ...one, losses: 1, decidedOnEnergy: 1 },
    });
    expect(counted(logOf('B', 'destroyed-energy'), 'B')).toEqual({
      ...{ ...one, wins: 1, destroyedOnEnergy: 1 },
    });
    expect(counted(logOf(null, 'destroyed'))).toEqual({ ...one, bothDestroyed: 1 });
    expect(counted(logOf(null, 'turn-limit', false))).toEqual({ ...one, noHits: 1 });
    expect(counted(logOf(null, 'turn-limit'))).toEqual({ ...one, evenAfterHits: 1 });
  });

  it('notices when a swap changes the winner or the turn', () => {
    const result = (winner: 'A' | 'B' | null, turns = 9) =>
      ({ winner, reason: 'destroyed', turns }) as const;
    expect(isMirrored(result('A'), result('B'))).toBe(true);
    expect(isMirrored(result(null), result(null))).toBe(true);
    expect(isMirrored(result('A'), result('A'))).toBe(false);
    expect(isMirrored(result('A'), result(null))).toBe(false);
    expect(isMirrored(result('A'), result('B', 10))).toBe(false);
  });
});

describe('the report', () => {
  const pairing = (first: string, second: string, tally: Partial<Tally>): Pairing => ({
    first,
    second,
    tally: { ...emptyTally(), matches: 100, turns: 1000, ...tally },
  });

  it('has a margin of error that shrinks with the seeds', () => {
    expect(marginOf(100)).toBeCloseTo(9.8);
    expect(marginOf(2000)).toBeCloseTo(2.19);
  });

  it('averages a bot over the others, and lists the ones that clearly beat it', () => {
    const rows = standings(
      [
        pairing('X', 'Y', { wins: 60, losses: 20, noHits: 20 }),
        pairing('X', 'Z', { losses: 54, wins: 46 }),
        pairing('Y', 'Z', { wins: 100 }),
        pairing('X', 'X', { noHits: 100 }),
      ],
      3,
    );
    expect(rows).toEqual([
      { name: 'Y', share: 65, won: 60, lost: 30, drawn: 10, counters: ['X'] },
      { name: 'X', share: 58, won: 53, lost: 37, drawn: 10, counters: ['Z'] },
      { name: 'Z', share: 27, won: 27, lost: 73, drawn: 0, counters: ['Y'] },
    ]);
  });

  it('says a bot dominates only from 65% and without a counter', () => {
    const row = { name: 'X', won: 0, lost: 0, drawn: 0, share: 65, counters: [] };
    expect(dominant([row])).toEqual([row]);
    expect(dominant([{ ...row, share: 64.9 }])).toEqual([]);
    expect(dominant([{ ...row, counters: ['Y'] }])).toEqual([]);
  });

  it('has a row for each way to win, which add up to all wins', () => {
    const wins = { decidedOnHealth: 5, decidedOnEnergy: 20, destroyedOnEnergy: 10 };
    const text = report(
      [
        pairing('X', 'Y', { wins: 60, losses: 15, noHits: 25, ...wins }),
        pairing('X', 'X', { noHits: 100 }),
      ],
      50,
    );
    expect(text.split('\n').filter((line) => line.startsWith('| Win'))).toEqual([
      '| Win: the other bot was destroyed | 40.0% | 0.0% |',
      '| Win: more health after turn 200 | 5.0% | 0.0% |',
      '| Win: more energy, equal health after turn 200 | 20.0% | 0.0% |',
      '| Win: more energy, both destroyed on the same turn | 10.0% | 0.0% |',
    ]);
  });

  it('says draws are too common only above 25%, without counting a bot against itself', () => {
    const withDraws = (drawn: number) =>
      report(
        [
          pairing('X', 'Y', { wins: 100 - drawn, bothDestroyed: drawn }),
          pairing('X', 'X', { noHits: 100, turns: 20_000 }),
        ],
        50,
      );
    expect(withDraws(25)).toContain('- Draws are too common: **no**, 25.0%');
    expect(withDraws(26)).toContain('- Draws are too common: **yes**, 26.0%');
    expect(withDraws(26)).toContain('| **All draws** | 26.0% | 100.0% |');
    expect(withDraws(26)).toContain('| Draw: both destroyed on the same turn | 26.0% | 0.0% |');
    expect(withDraws(26)).toContain('| **Average turns** | 10 | 200 |');
  });
});

describe('docs/balance.md', () => {
  const doc = readFileSync(resolve(import.meta.dirname, '../../../docs/balance.md'), 'utf8');
  const [, tables = ''] = /<!-- tables -->\n([^]*)\n<!-- end of tables -->/.exec(doc) ?? [];
  const seeds = seedList('000000', 2000);
  const cells = (line: string) => line.split('|').map((cell) => cell.trim());

  it('has the tables for the present bots, seeds, map and engine', () => {
    expect(tables.split('\n')[0]).toBe(describeInputs('000000', seeds));
  });

  // Playing all of them takes about a minute, so this plays three of the quickest. They also
  // notice most rule changes that keep the engine's version. With Lookout, matches reach turn 200.
  it.each([
    ['Patrol', 'Flanker'],
    ['Sniper', 'Flanker'],
    ['Hunter', 'Lookout'],
  ])('has what the command prints for %s and %s', (first, second) => {
    const tally = playPairing(botNamed(first), botNamed(second), seeds);
    expect(tables).toContain(`\n| ${pairingRow({ first, second, tally }).join(' | ')} |\n`);
  });

  it('has standings and a draw rate that follow from its pairings', () => {
    const pairs = [...tables.matchAll(/^\| (\w+) v (\w+) \|.*$/gm)].map(([line, a, b]) => {
      const [drawn = NaN, share = NaN] = cells(line).slice(4, 6).map(parseFloat);
      return { a, b, drawn, share };
    });
    expect(pairs).toHaveLength(78);
    const mean = (values: number[]) => values.reduce((sum, n) => sum + n, 0) / values.length;
    for (const { name } of tournamentBots) {
      const shares = pairs.flatMap(({ a, b, share }) =>
        a === name ? share : b === name ? 100 - share : [],
      );
      const [row = ''] = new RegExp(`^\\| ${name} \\|.*$`, 'm').exec(tables) ?? [];
      expect(Math.abs(parseFloat(cells(row)[2] ?? '') - mean(shares))).toBeLessThan(0.11);
    }
    const [, drawn = ''] = /\*\*All draws\*\* \| ([\d.]+)%/.exec(tables) ?? [];
    expect(Math.abs(parseFloat(drawn) - mean(pairs.map((pair) => pair.drawn)))).toBeLessThan(0.11);
  });
});
