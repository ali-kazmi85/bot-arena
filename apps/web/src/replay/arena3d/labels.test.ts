import { arena1, facingSchema, GRID_SIZE } from '@bot-arena/contracts';
import { expect, it } from 'vitest';
import { at } from '../testMatch.ts';
import { createCamera, fit, project } from './camera.ts';
import { placeNames, type Box } from './labels.ts';
import { placeOf } from './place.ts';
import { named, solids, testArena } from './testArena.ts';

const HEIGHT = 27;
/** The arena's place in the smallest window that the player fits in, in others, and in the design. */
const STAGES = [
  { width: 360, height: 388 },
  { width: 796, height: 364 },
  { width: 640, height: 320 },
  { width: 1230, height: 660 },
];
/** The longest that a name can be drawn, and “You”. */
const WIDTHS = [
  [150, 150],
  [30, 150],
  [150, 30],
  [30, 30],
] as const;

const open = Array.from({ length: GRID_SIZE ** 2 }, (_, index) => ({
  x: index % GRID_SIZE,
  y: Math.floor(index / GRID_SIZE),
})).filter(({ x, y }) => !arena1.walls.some((wall) => wall.x === x && wall.y === y));

/** The box on the screen around everything solid that belongs to bot A in a cell. */
const boxes = (() => {
  const { camera, scene, show } = testArena();
  const stage = { width: 1000, height: 1000 };
  const cell = fit(camera, stage);
  const shapes = facingSchema.options.map((facing) => {
    show({
      bots: [
        { id: 'A', ...at(5, 5, facing) },
        { id: 'B', ...at(5, 5, facing) },
      ],
      pickups: [],
    });
    const middle = project(camera, placeOf({ x: 5, y: 5 }), stage);
    return [named(scene, 'bot-A'), named(scene, 'bot-B')].flatMap(solids).flatMap((mesh) => {
      const position = mesh.geometry.getAttribute('position');
      return Array.from({ length: position.count }, (_, index) => {
        const corner = placeOf({ x: 0, y: 0 }).fromBufferAttribute(position, index);
        const { x, y } = project(camera, corner.applyMatrix4(mesh.matrixWorld), stage);
        return { x: (x - middle.x) / cell, y: (y - middle.y) / cell };
      });
    });
  });
  const [xs, ys] = [shapes.flat().map(({ x }) => x), shapes.flat().map(({ y }) => y)];
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
  };
})();

const overlaps = (a: Box, b: Box) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

for (const stage of STAGES) {
  it(`keeps names apart, inside and off the bots at ${stage.width}x${stage.height}, for every pair of cells`, () => {
    const camera = createCamera();
    const cell = fit(camera, stage);
    const boxOf = (place: (typeof open)[number]): Box => {
      const { x, y } = project(camera, placeOf(place), stage);
      const { left, right, top, bottom } = boxes;
      return {
        left: x + left * cell,
        right: x + right * cell,
        top: y + top * cell,
        bottom: y + bottom * cell,
      };
    };
    const around = new Map(open.map((place) => [place, boxOf(place)]));
    const wrong: string[] = [];
    let far = 0;
    for (const [a, boxA] of around) {
      for (const [b, boxB] of around) {
        if (a === b) continue;
        for (const [first, second] of WIDTHS) {
          const names = placeNames(
            {
              bots: [
                { id: 'A', ...at(a.x, a.y) },
                { id: 'B', ...at(b.x, b.y) },
              ],
              pickups: [],
            },
            [
              { width: first, height: HEIGHT },
              { width: second, height: HEIGHT },
            ],
            { camera, stage, cell },
          );
          const [nameA, nameB] = names;
          const isFine =
            !overlaps(nameA, nameB) &&
            names.every(
              (name) =>
                !overlaps(name, boxA) &&
                !overlaps(name, boxB) &&
                name.left >= 0 &&
                name.top >= 0 &&
                name.right <= stage.width &&
                name.bottom <= stage.height,
            );
          if (!isFine) wrong.push(`${a.x},${a.y} ${b.x},${b.y} ${first} ${second}`);
          // How far a name is from its own bot.
          for (const [name, bot] of [
            [nameA, boxA],
            [nameB, boxB],
          ] as const) {
            const across = Math.max(name.left - bot.right, bot.left - name.right, 0);
            const down = Math.max(name.top - bot.bottom, bot.top - name.bottom, 0);
            far = Math.max(far, across, down);
          }
        }
      }
    }
    expect(wrong.slice(0, 5).concat(String(wrong.length))).toEqual(['0']);
    expect(far).toBeLessThan(0.35 * cell);
  });
}
