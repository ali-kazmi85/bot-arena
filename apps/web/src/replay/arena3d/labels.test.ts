import {
  arena1,
  botIdSchema,
  facingSchema,
  GRID_SIZE,
  type MatchState,
} from '@bot-arena/contracts';
import { expect, it } from 'vitest';
import { HIGHEST, OVERHEAD, type Angle } from '../cameraModel.ts';
import { placeNames, type Box } from '../labels.ts';
import { pictureOf } from '../picture.ts';
import { at } from '../testMatch.ts';
import { otherBot } from '../turnView.ts';
import { phaseOf } from '../viewer.ts';
import { fit, follow, project, type Size } from './camera.ts';
import { situationOf } from './labels.ts';
import { placeOf } from './place.ts';
import { linesOf } from './readArena.ts';
import { named, ORBITS, solids, testArena } from './testArena.ts';

const HEIGHT = 27;
/** The arena's place in the smallest window that the player fits in, in others, and in the design. */
const STAGES = [
  { width: 360, height: 388 },
  { width: 860, height: 430 },
  { width: 640, height: 320 },
  { width: 1230, height: 660 },
] as const;
/** The longest that a name can be drawn, and “You”. */
const WIDTHS = [
  [150, 150],
  [30, 150],
  [150, 30],
  [30, 30],
] as const;
/** Half of how wide a ray is with its dark edge, in cells. */
const RAY = 0.085;

const open = Array.from({ length: GRID_SIZE ** 2 }, (_, index) => ({
  x: index % GRID_SIZE,
  y: Math.floor(index / GRID_SIZE),
})).filter(({ x, y }) => !arena1.walls.some((wall) => wall.x === x && wall.y === y));

type Offset = (typeof open)[number];
type Two = readonly [Box, Box];

const stateOf = (a: Offset, b: Offset): MatchState => ({
  bots: [
    { id: 'A', ...at(a.x, a.y) },
    { id: 'B', ...at(b.x, b.y) },
  ],
  pickups: [],
});

/**
 * An arena at an angle, or from overhead, and the boxes on the screen around all that belongs to each
 * bot while both are hit: its body, its health and the rays. In cells from the middle of its own.
 * `offset` is from bot A to bot B, and `cell` is how many pixels a cell is.
 */
function measure(cell: (arena: ReturnType<typeof testArena>) => number, angle?: Angle) {
  // Each bot can have either shape.
  const arenas = [testArena('A'), testArena('B')] as const;
  if (angle) for (const { orbit } of arenas) orbit(angle);
  const [first] = arenas;
  const { camera } = first;
  const size = cell(first);
  for (const { setCell } of arenas) setCell(size);
  const stage = { width: 1000, height: 1000 };
  const known = new Map<string, Two>();
  const boxesFor = (offset: Offset): Two => {
    // Only orbit moves a bot's health aside for the other one.
    const { x, y } = angle ? offset : { x: 0, y: 0 };
    const key = `${x} ${y}`;
    const found = known.get(key);
    if (found) return found;
    // It's another stage only for this.
    const { left, right, top, bottom } = camera;
    const pixels = fit(camera, stage, angle?.tilt);
    const cells = [
      { x: 5, y: 5 },
      { x: 5 + x, y: 5 + y },
    ] as const;
    const seen = cells.map(() => ({ xs: [] as number[], ys: [] as number[] }));
    for (const facing of facingSchema.options) {
      const state: MatchState = {
        bots: [
          { id: 'A', ...at(cells[0].x, cells[0].y, facing) },
          { id: 'B', ...at(cells[1].x, cells[1].y, facing) },
        ],
        pickups: [],
      };
      const hits = botIdSchema.options.map((bot) => ({
        ...{ type: 'hit' as const, bot, health: 2 },
        by: otherBot(bot),
      }));
      const view = { before: state, after: state, effects: hits, sensors: [] };
      for (const { scene, draw } of arenas) {
        draw(pictureOf(view, phaseOf(1, 1)));
        const rays = named(scene, 'effects').children.filter(({ name }) => name === 'hit');
        expect(rays).toHaveLength(2);
        cells.forEach((place, index) => {
          const middle = project(camera, placeOf(place), stage);
          const add = (corner: ReturnType<typeof placeOf>, edge: number) => {
            const { x: left, y: top } = project(camera, corner, stage);
            for (const side of [-edge, edge]) {
              seen[index]?.xs.push((left - middle.x) / pixels + side);
              seen[index]?.ys.push((top - middle.y) / pixels + side);
            }
          };
          for (const mesh of solids(named(scene, index === 0 ? 'bot-A' : 'bot-B'))) {
            const position = mesh.geometry.getAttribute('position');
            for (let vertex = 0; vertex < position.count; vertex += 1) {
              const corner = placeOf(place).fromBufferAttribute(position, vertex);
              add(corner.applyMatrix4(mesh.matrixWorld), 0);
            }
          }
          const hit = rays[index];
          if (!hit) throw new Error('There is no hit.');
          for (const end of linesOf(named(hit, 'tone')).flat()) add(end, RAY);
        });
      }
    }
    const [a, b] = seen.map(({ xs, ys }) => ({
      left: Math.min(...xs),
      right: Math.max(...xs),
      top: Math.min(...ys),
      bottom: Math.max(...ys),
    }));
    if (!a || !b) throw new Error('There are two bots.');
    Object.assign(camera, { left, right, top, bottom });
    camera.updateProjectionMatrix();
    known.set(key, [a, b]);
    return [a, b];
  };
  return { camera, boxesFor };
}

const overlaps = (a: Box, b: Box) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const degrees = (radians: number) => Math.round((radians * 180) / Math.PI);

interface Look {
  stage: Size;
  angle?: Angle;
  isFollow?: boolean;
  /** How far apart the bots are at most. */
  reach: number;
  cells: Offset[];
}
const isAtEdge = ({ x, y }: Offset) => [x, y].some((place) => place === 0 || place === 11);
const looks: Look[] = [
  ...STAGES.map((stage) => ({ stage, reach: GRID_SIZE, cells: open })),
  ...STAGES.map((stage) => ({ stage, reach: 3, cells: open, isFollow: true })),
  // From other angles only bots near each other, which are those that can be in the way.
  ...ORBITS.map((angle, index) => ({
    stage: STAGES[index % STAGES.length] ?? STAGES[0],
    ...{ angle, reach: 2, cells: open },
  })),
  // All around, along the arena's edges.
  ...Array.from({ length: 24 }, (_, step) => ({
    stage: STAGES[step % 2] ?? STAGES[0],
    angle: {
      turn: (step * Math.PI) / 12,
      tilt: [OVERHEAD.tilt, 0.95, HIGHEST][step % 3] ?? HIGHEST,
    },
    reach: 1,
    cells: open.filter(isAtEdge),
  })),
];

for (const { stage, angle, isFollow, reach, cells } of looks) {
  const from = angle
    ? `${degrees(angle.turn)}° around and ${degrees(angle.tilt)}° up`
    : isFollow
      ? 'the follow camera'
      : 'overhead';
  it(`keeps names apart, inside, off the bots and their health, and out of the rays of a hit at ${stage.width}x${stage.height}, from ${from}`, () => {
    const cellOf = ({ camera }: Pick<ReturnType<typeof testArena>, 'camera'>, bot: Offset) =>
      isFollow ? follow(camera, stage, bot) : fit(camera, stage, angle?.tilt);
    const arena = measure((one) => cellOf(one, { x: 5, y: 5 }), angle);
    const { camera, boxesFor } = arena;
    const wrong: string[] = [];
    let [far, checked] = [0, 0];
    for (const a of cells) {
      const cell = cellOf(arena, a);
      const [left, top] = [camera.left * cell, -camera.top * cell];
      const edge = { left, top, right: left + stage.width, bottom: top + stage.height };
      const boxOf = (place: Offset, box: Box): Box => {
        const { x, y } = project(camera, placeOf(place), stage);
        return {
          left: left + x + box.left * cell,
          right: left + x + box.right * cell,
          top: top + y + box.top * cell,
          bottom: top + y + box.bottom * cell,
        };
      };
      for (const b of open) {
        const offset = { x: b.x - a.x, y: b.y - a.y };
        if (a === b || Math.max(Math.abs(offset.x), Math.abs(offset.y)) > reach) continue;
        const middle = project(camera, placeOf(b), stage);
        const isSeen =
          middle.x >= 0 && middle.x <= stage.width && middle.y >= 0 && middle.y <= stage.height;
        const [bodyA, bodyB] = boxesFor(offset);
        const boxes = [boxOf(a, bodyA), boxOf(b, bodyB)] as const;
        const situation = situationOf(stateOf(a, b), { camera, stage, cell, orbit: angle?.tilt });
        for (const [first, second] of WIDTHS) {
          const names = placeNames(
            () => situation,
            [
              { width: first, height: HEIGHT },
              { width: second, height: HEIGHT },
            ],
          )(0);
          checked += 1;
          // The name of a bot that the follow camera doesn't show isn't there either.
          const shown = isSeen ? names : [names[0]];
          const isFine =
            !(isSeen && overlaps(...names)) &&
            shown.every(
              (name) =>
                !boxes.some((box) => overlaps(name, box)) &&
                name.left >= edge.left &&
                name.top >= edge.top &&
                name.right <= edge.right + 1e-9 &&
                name.bottom <= edge.bottom + 1e-9,
            );
          if (!isFine) wrong.push(`${a.x},${a.y} ${b.x},${b.y} ${first} ${second}`);
          // How far a name is from its own bot.
          shown.forEach((name, index) => {
            const bot = boxes[index as 0 | 1];
            const across = Math.max(name.left - bot.right, bot.left - name.right, 0);
            const down = Math.max(name.top - bot.bottom, bot.top - name.bottom, 0);
            far = Math.max(far, across / cell, down / cell);
          });
        }
      }
    }
    expect(checked).toBeGreaterThan(700);
    expect(wrong.slice(0, 5).concat(String(wrong.length))).toEqual(['0']);
    expect(far).toBeLessThan(0.35);
  });
}

it('leaves the energy that a bot has just taken in view', () => {
  const { camera } = testArena();
  for (const stage of STAGES) {
    const cell = fit(camera, stage);
    const [left, top] = [camera.left * cell, -camera.top * cell];
    for (const a of open) {
      for (const b of open) {
        if (a === b || Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) > 3) continue;
        for (const [first, second] of WIDTHS) {
          const names = placeNames(
            () => situationOf(stateOf(a, b), { camera, stage, cell }),
            [
              { width: first, height: HEIGHT },
              { width: second, height: HEIGHT },
            ],
          )(0);
          // It rises at the right of the bot that took it, up to the height of its health.
          for (const taker of [a, b]) {
            const { x, y } = project(camera, placeOf(taker), stage);
            const gem = {
              left: left + x + 0.55 * cell,
              right: left + x + cell,
              top: top + y - cell,
              bottom: top + y - 0.1 * cell,
            };
            expect(names.some((box) => overlaps(box, gem))).toBe(false);
          }
        }
      }
    }
  }
});
