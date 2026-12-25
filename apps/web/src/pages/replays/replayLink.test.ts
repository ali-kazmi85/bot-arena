import { afterEach, expect, it, vi } from 'vitest';
import { HIDDEN_RESULT, hidesResult, noteResultShown } from './replayLink.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

it('hides the result only for the entry of a match that was just run', () => {
  expect(hidesResult(HIDDEN_RESULT)).toBe(true);
  // As the browser gives it back, and with something that a later release may add.
  expect(hidesResult(structuredClone({ ...HIDDEN_RESULT, more: 1 }))).toBe(true);
});

it.each([
  ...[null, undefined, true, 1, '', 'hidesResult', [], {}, [true], new Date(0)],
  ...[false, 1, 'true', null, undefined, {}, [true]].map((value) => ({ hidesResult: value })),
  ...[{ practice: { seed: '000004', opponent: 'sentry' } }, { HidesResult: true }],
])('shows the result with %j in the entry', (state) => {
  expect(hidesResult(state)).toBe(false);
});

it('forgets it once the result was shown, and keeps the rest of the entry', () => {
  for (const [before, after] of [
    [
      { usr: HIDDEN_RESULT, key: 'abc', idx: 4 },
      { usr: null, key: 'abc', idx: 4 },
    ],
    [null, { usr: null }],
  ]) {
    const history = { state: before as unknown, replaceState: vi.fn() };
    vi.stubGlobal('window', { history });
    noteResultShown();
    // Without an address, it stays as it is.
    expect(history.replaceState.mock.calls).toEqual([[after, '']]);
  }
});
