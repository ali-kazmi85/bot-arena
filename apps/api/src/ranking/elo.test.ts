import { expect, it } from 'vitest';
import { ratingChange } from './elo.ts';

it('gives the numbers of 06-ranked-result.png, one series after the other', () => {
  const rows = [
    [1216, 6.5, 5.5],
    [1188, 7, 5.6],
    [1231, 4, -2.3],
    [1174, 8, 8.0],
    [1240, 5.5, 2.7],
  ] as const;
  let rating = 1200;
  for (const [opponentRating, points, shown] of rows) {
    const change = ratingChange(rating, opponentRating, points);
    expect(Math.round(change * 10) / 10).toBe(shown);
    rating += change;
  }
  expect(Math.round(rating)).toBe(1220);
});

it('is fair to both sides, and never more than 32', () => {
  expect(ratingChange(1200, 1200, 5)).toBe(0);
  expect(ratingChange(1200, 1200, 10)).toBe(16);
  // 400 more means ten times the odds.
  expect(ratingChange(1600, 1200, 10)).toBeCloseTo(32 / 11, 12);
  for (const difference of [0, 1, 15.96, 400, 5_000, 1e9]) {
    for (let points = 0; points <= 10; points += 0.5) {
      const change = ratingChange(1200 + difference, 1200, points);
      expect(change).toBeCloseTo(-ratingChange(1200, 1200 + difference, 10 - points), 10);
      expect(Math.abs(change)).toBeLessThanOrEqual(32);
    }
  }
});
