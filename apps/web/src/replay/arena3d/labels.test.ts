import { arena1, facingSchema, GRID_SIZE, type MatchState } from '@bot-arena/contracts';
import { expect, it } from 'vitest';
import { at } from '../testMatch.ts';
import type { Angle } from '../cameraModel.ts';
import { fit, project } from './camera.ts';
import { placeNames, type Box } from './labels.ts';
import { placeOf } from './place.ts';
import { named, ORBITS, solids, testArena } from './testArena.ts';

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

type Offset = (typeof open)[number];

/**
 * An arena at an angle, or from overhead, and the boxes on the screen around everything solid that
 * belongs to each bot, in cells from the middle of its own. `offset` is from bot A to bot B.
 */
function measure(angle?: Angle) {
  // Each bot can have either shape.
  const arenas = [testArena('A'), testArena('B')] as const;
  if (angle) for (const { orbit } of arenas) orbit(angle);
  const [{ camera }] = arenas;
  const stage = { width: 1000, height: 1000 };
  const known = new Map<string, [Box, Box]>();
  const boxesFor = (offset: Offset): [Box, Box] => {
    // Only orbit moves a bot's health aside for the other one.
    const { x, y } = angle ? offset : { x: 0, y: 0 };
    const key = `${x} ${y}`;
    const found = known.get(key);
    if (found) return found;
    const cell = fit(camera, stage, angle?.tilt);
    const cells = [
      { x: 5, y: 5 },
      { x: 5 + x, y: 5 + y },
    ];
    const seen = cells.map(() => ({ xs: [] as number[], ys: [] as number[] }));
    for (const facing of facingSchema.options) {
      const [a, b] = cells.map((place) => at(place.x, place.y, facing));
      if (!a || !b) throw new Error('There are two bots.');
      for (const { show } of arenas) {
        show({
          bots: [
            { id: 'A', ...a },
            { id: 'B', ...b },
          ],
          pickups: [],
        });
      }
      const drawn = arenas.flatMap(({ scene }) =>
        cells.map((place, index) => ({ scene, place, index })),
      );
      for (const { scene, place, index } of drawn) {
        const middle = project(camera, placeOf(place), stage);
        for (const mesh of solids(named(scene, index === 0 ? 'bot-A' : 'bot-B'))) {
          const position = mesh.geometry.getAttribute('position');
          for (let vertex = 0; vertex < position.count; vertex += 1) {
            const corner = placeOf(place).fromBufferAttribute(position, vertex);
            const { x: left, y: top } = project(
              camera,
              corner.applyMatrix4(mesh.matrixWorld),
              stage,
            );
            seen[index]?.xs.push((left - middle.x) / cell);
            seen[index]?.ys.push((top - middle.y) / cell);
          }
        }
      }
    }
    const boxes = seen.map(({ xs, ys }) => ({
      left: Math.min(...xs),
      right: Math.max(...xs),
      top: Math.min(...ys),
      bottom: Math.max(...ys),
    })) as [Box, Box];
    known.set(key, boxes);
    return boxes;
  };
  return { camera, boxesFor };
}

const overlaps = (a: Box, b: Box) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

const overhead = STAGES.map((stage) => ({ stage, angle: undefined, reach: GRID_SIZE }));
/** From other angles only bots near each other, which are those that can be in the way. */
const orbits = ORBITS.map((angle, index) => ({
  stage: STAGES[index % STAGES.length] ?? { width: 360, height: 388 },
  angle,
  reach: 2,
}));

for (const { stage, angle, reach } of [...overhead, ...orbits]) {
  const degrees = (radians: number) => Math.round((radians * 180) / Math.PI);
  const from = angle ? `${degrees(angle.turn)}° around and ${degrees(angle.tilt)}° up` : 'overhead';
  it(`keeps names apart, inside and off the bots at ${stage.width}x${stage.height}, for every pair of cells, from ${from}`, () => {
    const { camera, boxesFor } = measure(angle);
    const cell = fit(camera, stage, angle?.tilt);
    const boxOf = (place: Offset, { left, right, top, bottom }: Box): Box => {
      const { x, y } = project(camera, placeOf(place), stage);
      return {
        left: x + left * cell,
        right: x + right * cell,
        top: y + top * cell,
        bottom: y + bottom * cell,
      };
    };
    const wrong: string[] = [];
    let far = 0;
    for (const a of open) {
      for (const b of open) {
        const offset = { x: b.x - a.x, y: b.y - a.y };
        if (a === b || Math.max(Math.abs(offset.x), Math.abs(offset.y)) > reach) continue;
        const [bodyA, bodyB] = boxesFor(offset);
        const [boxA, boxB] = [boxOf(a, bodyA), boxOf(b, bodyB)];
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
            { camera, stage, cell, orbit: angle?.tilt },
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

it('leaves the energy that a bot has just taken in view, where a name would be over it', () => {
  const { camera } = testArena();
  let [covered, checked] = [0, 0];
  for (const stage of STAGES) {
    const cell = fit(camera, stage);
    for (const a of open) {
      for (const b of open) {
        if (a === b || Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) > 3) continue;
        const state: MatchState = {
          bots: [
            { id: 'A', ...at(a.x, a.y) },
            { id: 'B', ...at(b.x, b.y) },
          ],
          pickups: [],
        };
        const name = { width: 30, height: HEIGHT };
        const place = (taken: Parameters<typeof placeNames>[3]) =>
          placeNames(state, [name, name], { camera, stage, cell }, taken);
        // It rises at the right of the bot that took it, up to the height of its health.
        const { x, y } = project(camera, placeOf(b), stage);
        const gem = {
          left: x + 0.55 * cell,
          right: x + cell,
          top: y - cell,
          bottom: y - 0.1 * cell,
        };
        const isOver = (names: readonly Box[]) => names.some((box) => overlaps(box, gem));
        checked += 1;
        if (isOver(place([]))) covered += 1;
        expect(isOver(place([{ bot: 'B', cell: b }]))).toBe(false);
      }
    }
  }
  expect(covered).toBeGreaterThan(checked / 100);
});
