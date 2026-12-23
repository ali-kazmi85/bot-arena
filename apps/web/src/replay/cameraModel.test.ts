import { expect, it, vi } from 'vitest';
import { CameraModel, HIGHEST, KEY_STEP, OVERHEAD } from './cameraModel.ts';

const degrees = (radians: number) => (radians * 180) / Math.PI;

it('starts overhead, which nothing can move', () => {
  const camera = new CameraModel();
  const listener = vi.fn();
  camera.subscribe(listener);
  camera.orbit(1, 1);
  expect(camera.name).toBe('overhead');
  expect(camera.angle).toEqual(OVERHEAD);
  camera.choose('follow');
  expect(listener).toHaveBeenCalledTimes(1);
  camera.orbit(1, 1);
  expect(camera.angle).toEqual(OVERHEAD);
  expect(listener).toHaveBeenCalledTimes(1);
});

it('starts to orbit at the overhead angle each time, and goes back there in one step', () => {
  const camera = new CameraModel();
  for (const next of ['overhead', 'follow'] as const) {
    camera.choose('orbit');
    expect(camera.angle).toEqual(OVERHEAD);
    camera.orbit(2, 0.3);
    expect(camera.angle).not.toEqual(OVERHEAD);
    // Choosing it again isn't a new start.
    const { angle } = camera;
    camera.choose('orbit');
    expect(camera.angle).toBe(angle);
    camera.choose(next);
    expect(camera.angle).toEqual(OVERHEAD);
  }
});

it('turns all the way around, but never lower than overhead or right over the arena', () => {
  const camera = new CameraModel();
  camera.choose('orbit');
  let seed = 25;
  const next = () => {
    seed = (seed * 48_271) % 2_147_483_647;
    return seed / 2_147_483_647 - 0.5;
  };
  const turns = new Set<number>();
  const tilts: number[] = [];
  for (let index = 0; index < 5000; index += 1) {
    // From a pixel at a time to a pointer that jumps across the screen.
    const size = 10 ** (index % 4) / 10;
    camera.orbit(next() * size, next() * size);
    turns.add((Math.floor(degrees(camera.angle.turn) / 30) + 12) % 12);
    tilts.push(camera.angle.tilt);
  }
  expect(turns.size).toBe(12);
  expect(Math.min(...tilts)).toBe(OVERHEAD.tilt);
  expect(Math.max(...tilts)).toBe(HIGHEST);
  expect(degrees(OVERHEAD.tilt)).toBeGreaterThan(30);
  expect(degrees(HIGHEST)).toBeLessThan(80);
});

it('gets from a corner to a side with six keys, and tells nobody of a move that it can’t make', () => {
  const camera = new CameraModel();
  camera.choose('orbit');
  for (let press = 0; press < 6; press += 1) camera.orbit(-KEY_STEP, 0);
  expect(camera.angle.turn).toBeCloseTo(0);
  const listener = vi.fn();
  const stop = camera.subscribe(listener);
  camera.orbit(0, -KEY_STEP);
  expect(listener).not.toHaveBeenCalled();
  camera.orbit(0, KEY_STEP);
  expect(listener).toHaveBeenCalledTimes(1);
  stop();
  camera.choose('overhead');
  expect(listener).toHaveBeenCalledTimes(1);
});
