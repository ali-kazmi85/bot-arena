import { expect, it } from 'vitest';
import { randomSeed } from './plan.ts';

it('makes seeds from the whole range', () => {
  const seeds = Array.from({ length: 2_000 }, randomSeed);
  for (const seed of seeds) expect(seed).toMatch(/^[0-9a-f]{6}$/);
  // Two of them can be the same, but hardly ten.
  expect(new Set(seeds).size).toBeGreaterThan(1_990);
  for (let digit = 0; digit < 6; digit += 1) {
    expect(new Set(seeds.map((seed) => seed[digit])).size).toBe(16);
  }
});
