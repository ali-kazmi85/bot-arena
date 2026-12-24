import { expect, it } from 'vitest';
import { TURN_MS } from '../playback.ts';
import { expectSoft } from './expectSoft.ts';
import { RECIPES } from './recipes.ts';
import { LOUDEST, MAX_SOUNDS, render, SAMPLE_RATE } from './synth.ts';

const energy = (samples: Float32Array) => samples.reduce((sum, value) => sum + value ** 2, 0);

it.each(Object.entries(RECIPES))('%s is soft, short, and silent at both ends', (name, recipe) => {
  expectSoft(name, recipe);
});

it('can’t be cut off with as many at once as there can be', () => {
  expect(LOUDEST * MAX_SOUNDS).toBeLessThanOrEqual(1);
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
  for (const recipe of Object.values(RECIPES)) expect(render(recipe)).toEqual(render(recipe));
});
