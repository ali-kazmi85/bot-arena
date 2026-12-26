import {
  endReasonSchema,
  isWonByEnergy,
  outcomeSchema,
  seedSchema,
  turnNumberSchema,
  type Outcome,
} from '@bot-arena/contracts';
import { CHALLENGE_STARTS } from '@bot-arena/script/rivals';
import { z } from 'zod';
import { sameContent, type Script } from '../scripts/content.ts';
import {
  newMatch,
  outcomeOf,
  playAgain,
  practiceMatchSchema,
  type PracticeMatch,
} from './match.ts';
import type { PracticeSetup } from './setup.ts';

/** How many starts a test plays, and a challenge too. */
export const STARTS = CHALLENGE_STARTS;

const startSchema = z
  .strictObject({
    seed: seedSchema,
    checksum: practiceMatchSchema.shape.checksum,
    /** How it went for the player, for the list. The replay shows what the engine says. */
    outcome: outcomeSchema,
    reason: endReasonSchema,
    turns: turnNumberSchema,
  })
  .refine(({ outcome, reason }) => !(isWonByEnergy(reason) && outcome === 'draw'));

/**
 * Ten practice matches that differ only in where they start. It's kept as one, so that the script
 * is there once and the matches that the player ran themselves aren't pushed out.
 */
export const startTestSchema = practiceMatchSchema.omit({ seed: true, checksum: true }).extend({
  starts: z
    .array(startSchema)
    .length(STARTS)
    .refine((starts) => new Set(starts.map(({ seed }) => seed)).size === STARTS),
});
export type StartTest = z.infer<typeof startTestSchema>;

export const seedsOf = ({ starts }: StartTest) => starts.map(({ seed }) => seed);

export function countOf({ starts }: Pick<StartTest, 'starts'>): Record<Outcome, number> {
  const count = { win: 0, draw: 0, loss: 0 };
  for (const { outcome } of starts) count[outcome] += 1;
  return count;
}

/** Whether two tests played versions of one script that say the same. */
export const sameScript = ({ script: a }: StartTest, { script: b }: StartTest) =>
  a.id === b.id && sameContent(a.content, b.content);

/** Whether two tests were against the same opponent from the same starts, in the same order. */
export const sameStarts = (a: StartTest, b: StartTest) =>
  a.opponent === b.opponent && seedsOf(a).join() === seedsOf(b).join();

/** One of the ten, as a match to watch. `index` counts from 0. */
export function matchOf(test: StartTest, index: number): PracticeMatch | null {
  const { opponent, name, script, engineVersion } = test;
  const start = test.starts[index];
  if (!start) return null;
  const { seed, checksum } = start;
  return { opponent, name, script, engineVersion, seed, checksum };
}

/**
 * Takes one step after another until one returns false, each on a timer of its own, so that the page
 * can respond in between. Returns how to stop it.
 */
function inSteps(step: () => boolean): () => void {
  const next = () => {
    if (step()) timer = setTimeout(next);
  };
  let timer = setTimeout(next);
  return () => {
    clearTimeout(timer);
  };
}

/**
 * Plays a script from each start, one match at a time, so that the page can respond in between. It
 * says when it's done, with `null` if the script can't run. Returns how to stop it.
 */
export function playStarts(
  id: string,
  script: Script,
  { opponent, seeds }: { opponent: PracticeSetup['opponent']; seeds: readonly string[] },
  onDone: (test: StartTest | null) => void,
): () => void {
  const starts: StartTest['starts'] = [];
  return inSteps(() => {
    const played = newMatch(id, script, { opponent, seed: seeds[starts.length] ?? '' });
    if (!played) {
      onDone(null);
      return false;
    }
    const { seed, checksum, ...shared } = played.match;
    const { reason, turns } = played.result;
    starts.push({ seed, checksum, outcome: outcomeOf(played.result), reason, turns });
    if (starts.length < seeds.length) return true;
    onDone({ ...shared, starts });
    return false;
  });
}

/**
 * Finds the first of some earlier tests that a test can be compared with: both have to go the same
 * way today. It plays their matches again, one at a time, so that no change to the engine, the map or
 * a bot can be forgotten. It says when it's done, with `null` if there is none. Returns how to stop it.
 */
export function findBefore(
  test: StartTest,
  earlier: readonly StartTest[],
  onDone: (before: StartTest | null) => void,
): () => void {
  let candidate = 0;
  let played = 0;
  return inSteps(() => {
    const before = earlier[candidate];
    if (!before) {
      onDone(null);
      return false;
    }
    const isOfBefore = played < STARTS;
    const match = matchOf(isOfBefore ? before : test, played % STARTS);
    if (match && playAgain(match)) {
      played += 1;
      if (played < 2 * STARTS) return true;
      onDone(before);
      return false;
    }
    // Nothing can be compared with a test that would go another way itself.
    candidate = isOfBefore ? candidate + 1 : earlier.length;
    played = 0;
    return true;
  });
}
