import { createHash } from 'node:crypto';
import { arena1 } from '@bot-arena/contracts';
import type { EventLog, Program } from '@bot-arena/contracts';
import { ENGINE_VERSION, playMatch } from '@bot-arena/engine';
import { parseScript } from '@bot-arena/script';
import { readArgs, readNumber, readSeed } from './args.ts';
import { tournamentBots } from './tournament-bots.ts';
import type { TournamentBot } from './tournament-bots.ts';
import { report } from './tournament-report.ts';

/** How a set of matches between two bots went, seen from the first one. */
export interface Tally {
  matches: number;
  wins: number;
  losses: number;
  /** Wins and losses by health after the last turn, instead of by destroying the other bot. */
  decidedOnHealth: number;
  /** Wins and losses by energy taken, after the last turn with equal health. */
  decidedOnEnergy: number;
  /** Wins and losses by energy taken, where both bots were destroyed on the same turn. */
  destroyedOnEnergy: number;
  /** Draws where both bots were destroyed on the same turn. */
  bothDestroyed: number;
  /** Draws after the last turn where no shot ever hit. */
  noHits: number;
  /** The other draws after the last turn. */
  evenAfterHits: number;
  turns: number;
  /** Seeds where swapping the starting positions changed which bot won, or on which turn. */
  changedBySwap: number;
}

export const emptyTally = (): Tally => ({
  matches: 0,
  wins: 0,
  losses: 0,
  decidedOnHealth: 0,
  decidedOnEnergy: 0,
  destroyedOnEnergy: 0,
  bothDestroyed: 0,
  noHits: 0,
  evenAfterHits: 0,
  turns: 0,
  changedBySwap: 0,
});

export interface Pairing {
  first: string;
  second: string;
  tally: Tally;
}

/** `count` different match seeds. They are as good as random, but `start` always gives the same. */
export function seedList(start: string, count: number): string[] {
  const seeds = new Set<string>();
  for (let index = 0; seeds.size < count; index += 1) {
    seeds.add(createHash('sha256').update(`${start}:${index}`).digest('hex').slice(0, 6));
  }
  return [...seeds];
}

function programOf({ name, text }: TournamentBot): Program {
  const { program } = parseScript(text);
  if (!program) throw new Error(`The tournament bot ${name} has errors in its script.`);
  return program;
}

/** Adds a match to a tally. `firstIs` is where the pairing's first bot started. */
export function countMatch(tally: Tally, { result, turns }: EventLog, firstIs: 'A' | 'B'): void {
  tally.matches += 1;
  tally.turns += result.turns;
  if (result.winner !== null) {
    tally[result.winner === firstIs ? 'wins' : 'losses'] += 1;
    if (result.reason === 'turn-limit') tally.decidedOnHealth += 1;
    if (result.reason === 'turn-limit-energy') tally.decidedOnEnergy += 1;
    if (result.reason === 'destroyed-energy') tally.destroyedOnEnergy += 1;
  } else if (result.reason === 'destroyed') {
    tally.bothDestroyed += 1;
  } else {
    const wasHit = turns.some(({ events }) => events.some(({ type }) => type === 'hit'));
    tally[wasHit ? 'evenAfterHits' : 'noHits'] += 1;
  }
}

/** Whether a match gave the same bot the win, on the same turn, after the bots swapped positions. */
export function isMirrored(result: EventLog['result'], swapped: EventLog['result']): boolean {
  const { winner } = swapped;
  const expected = winner && (winner === 'A' ? 'B' : 'A');
  return result.winner === expected && result.turns === swapped.turns;
}

/**
 * Plays two bots against each other on every seed, once from each starting position. A bot against
 * itself is played once a seed, because swapping the positions gives the very same match.
 */
export function playPairing(
  first: TournamentBot,
  second: TournamentBot,
  seeds: readonly string[],
): Tally {
  const [one, two] = [programOf(first), programOf(second)];
  const tally = emptyTally();
  for (const seed of seeds) {
    const { log } = playMatch({ map: arena1, seed, scripts: { A: one, B: two } });
    countMatch(tally, log, 'A');
    if (first === second) continue;
    const { log: swapped } = playMatch({ map: arena1, seed, scripts: { A: two, B: one } });
    countMatch(tally, swapped, 'B');
    if (!isMirrored(log.result, swapped.result)) tally.changedBySwap += 1;
  }
  return tally;
}

/** Changes if the bots, the seeds, the map or the engine's version do. */
const fingerprint = (seeds: string[]) =>
  createHash('sha256')
    .update(JSON.stringify([ENGINE_VERSION, arena1, seeds, tournamentBots]))
    .digest('hex')
    .slice(0, 12);

/** What the tables are made from, as printed above them. */
export const describeInputs = (start: string, seeds: string[]) =>
  `${tournamentBots.length} bots, ${seeds.length} seeds from list ${start}, map ${arena1.id}, engine ${ENGINE_VERSION}. Fingerprint of all these: ${fingerprint(seeds)}.`;

/** Plays every bot against every other and itself, and prints the tables in docs/balance.md. */
export function tournament(args: string[], play = playPairing): void {
  const { values } = readArgs(args, ['seeds', 'seed']);
  const seedCount = readNumber('seeds', values.seeds, { min: 1, max: 10_000, fallback: 2000 });
  // Not random by default, so that the command always prints the same.
  const start = values.seed === undefined ? '000000' : readSeed(values.seed);
  const seeds = seedList(start, seedCount);

  const pairings = tournamentBots.flatMap((first, index) =>
    tournamentBots.slice(index).map((second): Pairing => {
      const tally = play(first, second, seeds);
      return { first: first.name, second: second.name, tally };
    }),
  );
  console.log(describeInputs(start, seeds));
  console.log(report(pairings, seedCount));
}
