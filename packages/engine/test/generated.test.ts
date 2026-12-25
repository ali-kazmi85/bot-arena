import type { BotId, Cell, EventLog, Facing, MatchState } from '@bot-arena/contracts';
import { describe, expect, it } from 'vitest';
import { playMatch, serializeLog } from '../src/index.ts';
import { generatedMatches } from './generated.ts';
import { checkMatch, picture } from './replay.ts';

// Problems are collected as text, because an `expect` for each of 130,000 turns would be slow.

const matches = generatedMatches.map((input) => ({ input, output: playMatch(input) }));

/** What the matches have to include between them, or the checks below would prove less than they say. */
const kinds = [
  ...['shot', 'hit', 'turn', 'move', 'pickup at full health', 'pickup that heals'],
  ...['move-failed wall', 'move-failed same-cell', 'move-failed swap', 'move-failed occupied'],
  ...['move into a cell the other bot leaves', 'idle instruction-limit', 'idle script-ended'],
  ...['destroyed, won by A', 'destroyed, won by B', 'destroyed, won by nobody'],
  ...['turn-limit, won by A', 'turn-limit, won by B', 'turn-limit, won by nobody'],
  ...['turn-limit-energy, won by A', 'turn-limit-energy, won by B'],
  'turn-limit, drawn after equal energy',
];
/** Few of these random scripts are destroyed together. */
const rareKinds = [
  ...['destroyed-energy, won by A', 'destroyed-energy, won by B'],
  'destroyed, drawn after equal energy',
];

const behind: Record<Facing, Facing> = {
  north: 'south',
  south: 'north',
  east: 'west',
  west: 'east',
};
const turned = ({ x, y }: Cell): Cell => ({ x: 11 - x, y: 11 - y });

/** The same moment seen from the other side of the arena, where bot B is bot A. */
const otherSide = ({ bots: [a, b], pickups }: MatchState): MatchState => ({
  bots: [
    { id: 'A', ...turned(b), facing: behind[b.facing], health: b.health },
    { id: 'B', ...turned(a), facing: behind[a.facing], health: a.health },
  ],
  pickups: pickups.map(turned),
});

/** Every state of a match as text. Rotating a pair of pickups reorders it, so order is left out. */
const story = ({ initialState, turns }: EventLog, view = (state: MatchState) => state) =>
  [initialState, ...turns.map(({ state }) => state)]
    .map(view)
    .map(({ bots, pickups }) =>
      picture({ bots, pickups: [...pickups].sort((a, b) => a.x - b.x || a.y - b.y) }),
    )
    .join('\n');

describe('1,000 generated matches', { timeout: 60_000 }, () => {
  it('follow the rules on every turn, and reach every kind of event and ending', () => {
    const checked = matches.map(({ input, output }) => checkMatch(output, input.scripts));
    const problems = checked.flatMap((match, index) =>
      match.problems.map((text) => `match ${index}, ${text}`),
    );
    expect(matches).toHaveLength(1_000);
    expect(problems).toEqual([]);

    const counts = new Map<string, number>();
    for (const kind of checked.flatMap(({ seen }) => seen)) {
      counts.set(kind, (counts.get(kind) ?? 0) + 1);
    }
    expect(kinds.filter((kind) => (counts.get(kind) ?? 0) < 5)).toEqual([]);
    expect(rareKinds.filter((kind) => !counts.has(kind))).toEqual([]);
  });

  // On the same turn: match.test.ts has the one case where the shot comes a turn later.
  it('hit with every shot fired on a turn whose scan returned enemy', () => {
    let shots = 0;
    const misses = matches.flatMap(({ output: { log, traces } }, index) =>
      log.turns.flatMap(({ turn, events }) =>
        (['A', 'B'] as const).flatMap((id) => {
          const steps = traces[id].turns[turn - 1]?.steps ?? [];
          const saw = steps.some((step) => 'result' in step && step.result === 'enemy');
          const shot = events.some((event) => event.type === 'shot' && event.bot === id);
          if (!saw || !shot) return [];
          shots += 1;
          const hit = events.some((event) => event.type === 'hit' && event.bot !== id);
          return hit ? [] : `match ${index}, turn ${turn}, bot ${id}`;
        }),
      ),
    );
    expect(misses).toEqual([]);
    expect(shots).toBeGreaterThan(1_000);
  });

  it('went the same in version 1.0.0, except that energy broke no ties', () => {
    const ending = { 'destroyed-energy': 'destroyed', 'turn-limit-energy': 'turn-limit' } as const;
    let ties = 0;
    const changed = matches.filter(({ input, output: { log, traces } }) => {
      const old = JSON.parse(serializeLog(log)) as EventLog;
      Object.assign(old, { logVersion: 1, engineVersion: '1.0.0' });
      const { reason } = log.result;
      if (reason === 'destroyed-energy' || reason === 'turn-limit-energy') {
        ties += 1;
        const drawn = { winner: null, reason: ending[reason] };
        Object.assign(old.result, drawn);
        Object.assign(old.turns.at(-1)?.events.at(-1) ?? {}, drawn);
      }
      const before = playMatch(input, '1.0.0');
      return (
        serializeLog(before.log) !== serializeLog(old) ||
        JSON.stringify(before.traces) !== JSON.stringify(traces)
      );
    });
    expect(changed).toEqual([]);
    expect(ties).toBeGreaterThan(100);
  });

  it('swap the winner, and rotate every state, when the scripts are swapped', () => {
    const otherBot = { A: 'B', B: 'A' } as const;
    const wins: Record<BotId, number> = { A: 0, B: 0 };
    const problems = matches.flatMap(({ input, output: { log } }, index) => {
      const { A, B } = input.scripts;
      const swapped = playMatch({ ...input, scripts: { A: B, B: A } }).log;
      const { winner, reason, turns } = log.result;
      if (winner) wins[winner] += 1;
      const same =
        swapped.result.winner === (winner && otherBot[winner]) &&
        swapped.result.reason === reason &&
        swapped.result.turns === turns &&
        story(swapped) === story(log, otherSide);
      return same ? [] : `match ${index}`;
    });
    expect(problems).toEqual([]);
    expect(Math.min(wins.A, wins.B)).toBeGreaterThan(100);
  });
});
