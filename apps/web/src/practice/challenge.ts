import { findRival, rivals, type Rival } from '@bot-arena/script/rivals';
import { z } from 'zod';
import { countOf, startTestSchema, STARTS } from './startTest.ts';

/**
 * Ten matches against a rival, each from another start, and how many of their results the player has
 * seen. What comes after `shown` is a secret: only `shownOf` and `resultOf` may be used to show it.
 */
export const challengeSchema = startTestSchema.extend({
  opponent: z.enum(rivals.map(({ id }) => id)),
  shown: z.int().min(0).max(STARTS),
});
export type Challenge = z.infer<typeof challengeSchema>;

export function rivalOf({ opponent }: Challenge): Rival {
  const rival = findRival(opponent);
  if (!rival) throw new Error(`There is no rival ${opponent}.`);
  return rival;
}

export const isOver = ({ shown }: Challenge) => shown >= STARTS;

/** The results that the player has seen. */
export const shownOf = ({ starts, shown }: Challenge) => starts.slice(0, shown);

/** Wins, draws and losses among the results that the player has seen. */
export const countShown = (challenge: Challenge) => countOf({ starts: shownOf(challenge) });

/** Whether the results that the player has seen are enough, which can be before the last one. */
export const isReached = (challenge: Challenge) =>
  countShown(challenge).win >= rivalOf(challenge).target;

/** Whether the target was reached, or `null` until every result has been seen. */
export const hasBeaten = (challenge: Challenge): boolean | null =>
  isOver(challenge) ? isReached(challenge) : null;
