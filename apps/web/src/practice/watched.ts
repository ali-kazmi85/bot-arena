import { isOver, type Challenge } from './challenge.ts';
import type { PracticeMatch } from './match.ts';
import { matchOf, STARTS, type StartTest } from './startTest.ts';
import { challenges, practiceStore, startTests, type Found, type FoundMatch } from './store.ts';

/** The test or challenge that a match belongs to, and which of its starts it was, from 0. */
export type InSet = { id: string; index: number } & (
  { kind: 'test'; test: StartTest } | { kind: 'challenge'; test: Challenge }
);

/** `face-down` is a match of a challenge whose result the player hasn't seen yet. */
export type Watched = FoundMatch | { match: null; reason: 'face-down' };

/** The ID under which a match of a test or a challenge can be watched. */
export const idInTest = (testId: string, index: number) => `${testId}-${index + 1}`;

/** Finds a match to watch: one that was run on its own, or one of a test or a challenge. */
export function findWatched(
  id: string,
  stores = { practiceStore, startTests, challenges },
): { found: Watched; inSet: InSet | null; isOfSet: boolean } {
  const { testId, start } = /^(?<testId>[^-]+)-(?<start>[1-9]\d?)$/.exec(id)?.groups ?? {};
  if (testId === undefined || Number(start) > STARTS) {
    return { found: stores.practiceStore.find(id), inSet: null, isOfSet: false };
  }
  const index = Number(start) - 1;
  const ofTest = stores.startTests.find(testId);
  if (ofTest.match) {
    const inSet: InSet = { id: testId, index, kind: 'test', test: ofTest.match };
    return { found: one(ofTest, index), inSet, isOfSet: true };
  }
  const ofChallenge = stores.challenges.find(testId);
  if (ofChallenge.match) {
    const { match: test } = ofChallenge;
    const isKnown = isOver(test) || index < test.shown;
    const inSet: InSet = { id: testId, index, kind: 'challenge', test };
    return isKnown
      ? { found: one(ofChallenge, index), inSet, isOfSet: true }
      : { found: { match: null, reason: 'face-down' }, inSet, isOfSet: true };
  }
  const found = ofChallenge.reason === 'missing' ? ofTest : ofChallenge;
  return { found, inSet: null, isOfSet: true };
}

function one(
  { match: set, problem }: Extract<Found<StartTest>, { match: object }>,
  index: number,
): Found<PracticeMatch> {
  const match = matchOf(set, index);
  return match ? { match, problem } : { match: null, reason: 'missing' };
}
