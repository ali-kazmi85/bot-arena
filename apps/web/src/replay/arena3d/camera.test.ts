import { GRID_SIZE } from '@bot-arena/contracts';
import { Vector3 } from 'three';
import { expect, it } from 'vitest';
import { HIGHEST, OVERHEAD } from '../cameraModel.ts';
import { createCamera, fit, follow, project, stand, type Size } from './camera.ts';
import { placeOf } from './place.ts';
import { FLOOR } from './shapes.ts';

let seed = 25;
const between = (from: number, to: number) => {
  seed = (seed * 48_271) % 2_147_483_647;
  return from + ((to - from) * seed) / 2_147_483_647;
};
/** The smallest places there are, and any others from a small generator. */
const sizes: Size[] = [
  { width: 360, height: 320 },
  // Beside the switch for the cameras, which only orbit and follow leave a row.
  { width: 580, height: 270 },
  { width: 580, height: 320 },
  { width: 300, height: 1200 },
  { width: 2500, height: 320 },
  ...Array.from({ length: 40 }, () => ({ width: between(300, 2600), height: between(320, 1400) })),
];
const far = GRID_SIZE / 2;
const corners = [-far, far].flatMap((x) =>
  [-far, far].flatMap((z) => [0, -FLOOR].map((y) => new Vector3(x, y, z))),
);
const isInside = ({ x, y }: { x: number; y: number }, { width, height }: Size, room = 0) =>
  x >= room && y >= room && x <= width - room && y <= height - room;

it('keeps the whole arena in view from every angle of orbit, in a place of any size', () => {
  const camera = createCamera();
  for (const size of sizes) {
    for (const tilt of [OVERHEAD.tilt, between(OVERHEAD.tilt, HIGHEST), HIGHEST]) {
      const cells = new Set<number>();
      for (let step = 0; step < 24; step += 1) {
        stand(camera, { turn: (step * Math.PI) / 12, tilt });
        cells.add(fit(camera, size, tilt));
        expect(camera.position.y).toBeGreaterThan(20);
        for (const corner of corners) {
          expect(isInside(project(camera, corner, size), size, 9)).toBe(true);
          // Nothing is so near or so far that it's cut off.
          expect(Math.abs(corner.clone().project(camera).z)).toBeLessThan(1);
        }
      }
      // Turning doesn't make it bigger or smaller.
      expect(cells.size).toBe(1);
      expect([...cells][0]).toBeGreaterThan(10);
    }
  }
});

it('follows a bot closely, with all that it can shoot around it and nothing beyond the arena', () => {
  const [camera, whole] = [createCamera(), createCamera()];
  const cells = [0, 3.3, 5.5, 11].flatMap((x) => [0, 4.7, 8, 11].map((y) => ({ x, y })));
  for (const size of sizes) {
    const cell = fit(whole, size);
    for (const bot of cells) {
      expect(follow(camera, size, bot)).toBeCloseTo(1.6 * cell);
      const { x, y } = project(camera, placeOf(bot), size);
      expect(isInside({ x, y }, size, 9)).toBe(true);
      expect((camera.right - camera.left) / (camera.top - camera.bottom)).toBeCloseTo(
        size.width / size.height,
      );
      expect(camera.left).toBeGreaterThanOrEqual(whole.left - 1e-9);
      expect(camera.right).toBeLessThanOrEqual(whole.right + 1e-9);
      expect(camera.top).toBeLessThanOrEqual(whole.top + 1e-9);
      expect(camera.bottom).toBeGreaterThanOrEqual(whole.bottom - 1e-9);
      for (const [stepX, stepY] of [
        [5, 0],
        [-5, 0],
        [0, 5],
        [0, -5],
      ] as const) {
        const other = { x: bot.x + stepX, y: bot.y + stepY };
        if (other.x < 0 || other.y < 0 || other.x > 11 || other.y > 11) continue;
        expect(isInside(project(camera, placeOf(other), size), size)).toBe(true);
        expect(isInside(project(camera, placeOf(other, 1.33), size), size)).toBe(true);
      }
    }
    // Away from the edges of the arena, the bot is in the middle.
    const middle = { x: 5.5, y: 5.5 };
    follow(camera, size, middle);
    const { x, y } = project(camera, placeOf(middle, 0.4), size);
    expect(x).toBeCloseTo(size.width / 2, 3);
    expect(y).toBeCloseTo(size.height / 2, 3);
  }
});
