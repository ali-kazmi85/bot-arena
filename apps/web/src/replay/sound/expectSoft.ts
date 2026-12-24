import { expect } from 'vitest';
import { LOUDEST, render, SAMPLE_RATE, type Recipe } from './synth.ts';

const largest = (samples: Float32Array) => Math.max(...samples.map(Math.abs));

/** For tests: that a sound is never loud, harsh or long, and doesn't click. */
export function expectSoft(name: string, recipe: Recipe) {
  const samples = render(recipe);
  expect(samples.every(Number.isFinite)).toBe(true);
  // As loud as its recipe says, so that the most there can be together still aren't cut off.
  expect(largest(samples)).toBeCloseTo(recipe.level * LOUDEST, 5);
  expect(recipe.level).toBeGreaterThan(0.4);
  expect(recipe.level).toBeLessThanOrEqual(1);
  // Silent, and close to it for half a millisecond, or it would click.
  const edge = Math.round(SAMPLE_RATE / 2000);
  expect([samples[0], samples.at(-1)]).toEqual([0, 0]);
  expect(largest(samples.slice(0, edge))).toBeLessThan(0.2 * largest(samples));
  expect(largest(samples.slice(-edge))).toBeLessThan(0.002);
  // Nor does it jump in between. A pure tone of 4,000 Hz at full level takes steps of this size.
  const steps = samples.slice(1).map((value, index) => value - (samples[index] ?? 0));
  expect(largest(steps)).toBeLessThan(2 * Math.PI * (4000 / SAMPLE_RATE) * LOUDEST);
  // Not a tick with nothing behind it.
  const energy = samples.reduce((sum, value) => sum + value ** 2, 0);
  expect(Math.sqrt(energy / samples.length)).toBeGreaterThan(0.02);
  // The end may ring. The others have to be over soon.
  const seconds = samples.length / SAMPLE_RATE;
  expect(seconds).toBeGreaterThan(0.1);
  expect(seconds).toBeLessThan(name === 'win' || name === 'end' ? 1 : 0.27);
}
