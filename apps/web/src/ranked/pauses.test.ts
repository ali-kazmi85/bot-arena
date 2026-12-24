import { expect, it } from 'vitest';
import { pauseAfter } from './pauses.ts';

it('grows, is longer in a hidden tab, and lets the server ask for more within reason', () => {
  const growing = [0, 1, 2, 3, 4, 50].map((failures) => pauseAfter(failures, undefined, false));
  expect(growing).toEqual([1_000, 2_000, 4_000, 8_000, 15_000, 15_000]);
  expect([0, 3, 4].map((failures) => pauseAfter(failures, undefined, true))).toEqual([
    10_000, 10_000, 15_000,
  ]);
  expect([1, 5, 20, 1e9].map((asked) => pauseAfter(1, asked, false))).toEqual([
    2_000, 5_000, 20_000, 60_000,
  ]);
  expect(pauseAfter(0, 5, true)).toBe(10_000);
});
