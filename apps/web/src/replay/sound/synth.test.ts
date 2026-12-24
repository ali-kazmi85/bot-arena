import { expect, it } from 'vitest';
import { VERSIONS } from '../../../dev/versions.ts';
import { TURN_MS } from '../playback.ts';
import { RECIPES } from './recipes.ts';
import { LOUDEST, MAX_SOUNDS, render, SAMPLE_RATE } from './synth.ts';

const every = Object.entries(VERSIONS).flatMap(([name, versions]) =>
  versions.map(({ words, recipe }) => ({ name, words, recipe })),
);
const largest = (samples: Float32Array) => Math.max(...samples.map(Math.abs));
const energy = (samples: Float32Array) => samples.reduce((sum, value) => sum + value ** 2, 0);

it.each(every)('$name, “$words”: soft, short, and silent at both ends', ({ name, recipe }) => {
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
  // Not a tick with nothing behind it.
  expect(Math.sqrt(energy(samples) / samples.length)).toBeGreaterThan(0.02);
  // The end may ring. The others have to be over soon.
  const seconds = samples.length / SAMPLE_RATE;
  expect(seconds).toBeGreaterThan(0.1);
  expect(seconds).toBeLessThan(name === 'win' || name === 'end' ? 1 : 0.27);
});

it('can’t be cut off with as many at once as there can be', () => {
  expect(LOUDEST * MAX_SOUNDS).toBeLessThanOrEqual(1);
});

it('starts nothing at once: no sound jumps from one sample to the next', () => {
  for (const { recipe, words } of every) {
    const samples = render(recipe);
    // A pure tone of 4,000 Hz at full level takes steps of this size.
    const step = 2 * Math.PI * (4000 / SAMPLE_RATE) * LOUDEST;
    const steps = samples.slice(1).map((value, index) => Math.abs(value - (samples[index] ?? 0)));
    expect(largest(steps), words).toBeLessThan(step);
  }
});

it('six sounds that differ', () => {
  const sounds = Object.values(RECIPES).map(render);
  expect(sounds).toHaveLength(6);
  // Tests tell them apart by their length.
  expect(new Set(sounds.map(({ length }) => length)).size).toBe(6);
  for (const [index, a] of sounds.entries()) {
    for (const b of sounds.slice(index + 1)) {
      const together = a.reduce((sum, value, at) => sum + value * (b[at] ?? 0), 0);
      expect(Math.abs(together) / Math.sqrt(energy(a) * energy(b))).toBeLessThan(0.3);
    }
  }
});

it('a shot, a hit and a failed move are over before the next turn at 4x', () => {
  for (const name of ['shot', 'hit', 'move-failed'] as const) {
    expect(render(RECIPES[name]).length / SAMPLE_RATE).toBeLessThan(TURN_MS / 4 / 1000);
  }
});

it('is the same every time', () => {
  for (const { recipe } of every) expect(render(recipe)).toEqual(render(recipe));
});
