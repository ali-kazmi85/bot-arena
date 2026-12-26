import { vi } from 'vitest';
import { findBefore, type StartTest } from './startTest.ts';
import type { StartTestStore } from './store.ts';

/** For tests: what the panel compares a stored test with, once that is known. */
export function beforeIn(tests: StartTestStore, id: string): StartTest | null {
  const { match } = tests.find(id);
  if (!match) return null;
  const isAlreadyFake = vi.isFakeTimers();
  if (!isAlreadyFake) vi.useFakeTimers();
  const onDone = vi.fn<(before: StartTest | null) => void>();
  findBefore(match, tests.earlier(id), onDone);
  vi.runAllTimers();
  if (!isAlreadyFake) vi.useRealTimers();
  const [call, ...more] = onDone.mock.calls;
  if (!call || more.length > 0) throw new Error('It has to be told once.');
  return call[0];
}
