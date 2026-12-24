import { matchOf, STARTS, type StartTest } from './startTest.ts';
import { practiceStore, startTests, type FoundMatch } from './store.ts';

/** The test that a match belongs to, and which of its starts it was, counted from 0. */
export interface InTest {
  id: string;
  test: StartTest;
  index: number;
}

/** The ID under which a match of a test can be watched. */
export const idInTest = (testId: string, index: number) => `${testId}-${index + 1}`;

/** Finds a match to watch: one that was run on its own, or one of a test. */
export function findWatched(
  id: string,
  stores = { practiceStore, startTests },
): { found: FoundMatch; inTest: InTest | null; isOfTest: boolean } {
  const { testId, start } = /^(?<testId>[^-]+)-(?<start>[1-9]\d?)$/.exec(id)?.groups ?? {};
  if (testId === undefined || Number(start) > STARTS) {
    return { found: stores.practiceStore.find(id), inTest: null, isOfTest: false };
  }
  const index = Number(start) - 1;
  const found = stores.startTests.find(testId);
  if (!found.match) return { found, inTest: null, isOfTest: true };
  const match = matchOf(found.match, index);
  return {
    found: match ? { match, problem: found.problem } : { match: null, reason: 'missing' },
    inTest: { id: testId, test: found.match, index },
    isOfTest: true,
  };
}
