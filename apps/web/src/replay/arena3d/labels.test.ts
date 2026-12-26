import {
  arena1,
  botIdSchema,
  facingSchema,
  GRID_SIZE,
  type MatchState,
} from '@bot-arena/contracts';
import { expect, it } from 'vitest';
import { HIGHEST, OVERHEAD, type Angle } from '../cameraModel.ts';
import { distanceTo, placeNames, type Box } from '../labels.ts';
import { pictureOf } from '../picture.ts';
import { at } from '../testMatch.ts';
import { otherBot } from '../turnView.ts';
import { phaseOf } from '../viewer.ts';
import { fit, follow, project, type Size } from './camera.ts';
import { situationOf } from './labels.ts';
import { placeOf } from './place.ts';
import { linesOf } from './readArena.ts';
import { named, ORBITS, solids, testArena } from './testArena.ts';

const HEIGHT = 19;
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

/** Points all over a gem, which is a square on its corner, in cells from its middle. */
const GEM = Array.from({ length: 81 }, (_, index) => {
  const [across, down] = [(index % 9) - 4, Math.floor(index / 9) - 4];
  return { x: across * 0.06, y: down * 0.06 };
}).filter(({ x, y }) => Math.abs(x) + Math.abs(y) < 0.25);

const open = Array.from({ length: GRID_SIZE ** 2 }, (_, index) => ({
  x: index % GRID_SIZE,
  y: Math.floor(index / GRID_SIZE),
})).filter(({ x, y }) => !arena1.walls.some((wall) => wall.x === x && wall.y === y));

type Offset = (typeof open)[number];
/** What is drawn of a bot that is hit, in cells from the middle of its own on the screen. */
interface Drawn {
  middle: Offset;
  /** Around its body and around its health. */
  boxes: readonly Box[];
  /** All along both sides of each ray. */
  rays: readonly Offset[];
}
type Two = readonly [Drawn, Drawn];

const stateOf = (a: Offset, b: Offset): MatchState => ({
  bots: [
    { id: 'A', ...at(a.x, a.y) },
    { id: 'B', ...at(b.x, b.y) },
  ],
  pickups: [],
});

/**
 * An arena at an angle, or from overhead, and what is drawn of both bots while they are hit. `offset`
 * is from bot A to bot B, and `cell` is how many pixels a cell is.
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
  const drawnFor = (offset: Offset): Two => {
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
    const seen = cells.map((place) => {
      const middle = project(camera, placeOf(place), stage);
      return {
        body: [] as Offset[],
        health: [] as Offset[],
        rays: [] as Offset[],
        toCells: (corner: ReturnType<typeof placeOf>): Offset => {
          const at = project(camera, corner, stage);
          return { x: (at.x - middle.x) / pixels, y: (at.y - middle.y) / pixels };
        },
      };
    });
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
        seen.forEach((bot, index) => {
          const object = named(scene, index === 0 ? 'bot-A' : 'bot-B');
          for (const part of ['body', 'health'] as const) {
            for (const mesh of solids(named(object, part))) {
              const position = mesh.geometry.getAttribute('position');
              for (let vertex = 0; vertex < position.count; vertex += 1) {
                const corner = placeOf(state.bots[0]).fromBufferAttribute(position, vertex);
                bot[part].push(bot.toCells(corner.applyMatrix4(mesh.matrixWorld)));
              }
            }
          }
          const hit = rays[index];
          if (!hit) throw new Error('There is no hit.');
          // They are the same for each facing and each shape.
          if (bot.rays.length > 0) return;
          for (const line of linesOf(named(hit, 'tone'))) {
            const [from, to] = [bot.toCells(line[0]), bot.toCells(line[1])];
            const length = Math.hypot(to.x - from.x, to.y - from.y);
            const edge = {
              x: ((from.y - to.y) / length) * RAY,
              y: ((to.x - from.x) / length) * RAY,
            };
            for (let step = 0; step <= 4; step += 1) {
              for (const side of [-1, 1]) {
                bot.rays.push({
                  x: from.x + ((to.x - from.x) * step) / 4 + side * edge.x,
                  y: from.y + ((to.y - from.y) * step) / 4 + side * edge.y,
                });
              }
            }
          }
        });
      }
    }
    const around = (points: Offset[]): Box => ({
      left: Math.min(...points.map((point) => point.x)),
      right: Math.max(...points.map((point) => point.x)),
      top: Math.min(...points.map((point) => point.y)),
      bottom: Math.max(...points.map((point) => point.y)),
    });
    const [a, b] = seen.map(({ body, health, rays }) => {
      const box = around(body);
      const middle = { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 };
      return { middle, boxes: [box, around(health)], rays };
    });
    if (!a || !b) throw new Error('There are two bots.');
    Object.assign(camera, { left, right, top, bottom });
    camera.updateProjectionMatrix();
    known.set(key, [a, b]);
    return [a, b];
  };
  return { camera, drawnFor };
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
  it(`keeps names by their own bots, apart, inside, off the bots and their health, and out of the rays of a hit at ${stage.width}x${stage.height}, from ${from}`, () => {
    const cellOf = ({ camera }: Pick<ReturnType<typeof testArena>, 'camera'>, bot: Offset) =>
      isFollow ? follow(camera, stage, bot) : fit(camera, stage, angle?.tilt);
    const arena = measure((one) => cellOf(one, { x: 5, y: 5 }), angle);
    const { camera, drawnFor } = arena;
    const wrong: string[] = [];
    let [checked, unclear] = [0, 0];
    for (const a of cells) {
      const cell = cellOf(arena, a);
      const [left, top] = [camera.left * cell, -camera.top * cell];
      const edge = { left, top, right: left + stage.width, bottom: top + stage.height };
      const toPixels = (place: Offset, { middle, boxes, rays }: Drawn): Drawn => {
        const { x, y } = project(camera, placeOf(place), stage);
        const move = (point: Offset) => ({
          x: left + x + point.x * cell,
          y: top + y + point.y * cell,
        });
        return {
          middle: move(middle),
          boxes: boxes.map((box) => {
            const [from, to] = [
              move({ x: box.left, y: box.top }),
              move({ x: box.right, y: box.bottom }),
            ];
            return { left: from.x, top: from.y, right: to.x, bottom: to.y };
          }),
          rays: rays.map(move),
        };
      };
      for (const b of open) {
        const offset = { x: b.x - a.x, y: b.y - a.y };
        if (a === b || Math.max(Math.abs(offset.x), Math.abs(offset.y)) > reach) continue;
        const middle = project(camera, placeOf(b), stage);
        const isSeen =
          middle.x >= 0 && middle.x <= stage.width && middle.y >= 0 && middle.y <= stage.height;
        const [drawnA, drawnB] = drawnFor(offset);
        const bots = [toPixels(a, drawnA), toPixels(b, drawnB)] as const;
        const situation = situationOf(stateOf(a, b), { camera, stage, cell, orbit: angle?.tilt });
        for (const [first, second] of WIDTHS) {
          const names = placeNames(
            () => situation,
            [
              { width: first, height: HEIGHT },
              { width: second, height: HEIGHT },
            ],
          ).after(0);
          checked += 1;
          const problems = isSeen && overlaps(...names) ? ['names meet'] : [];
          // The name of a bot that the follow camera doesn't show isn't there either.
          for (const index of isSeen ? ([0, 1] as const) : ([0] as const)) {
            const name = names[index];
            const own = distanceTo(name, bots[index].middle);
            const other = distanceTo(name, bots[index === 0 ? 1 : 0].middle);
            if (other < own - 1) problems.push('nearer to the other bot');
            else if (other < own * 1.1) unclear += 1;
            if (own > 1.35 * cell) problems.push('far from its bot');
            const isOver = bots.some(
              ({ boxes, rays }) =>
                boxes.some((box) => overlaps(name, box)) ||
                rays.some((ray) => distanceTo(name, ray) === 0),
            );
            if (isOver) problems.push('over a bot, health or rays');
            const isOut =
              name.left < edge.left - 1e-9 ||
              name.top < edge.top - 1e-9 ||
              name.right > edge.right + 1e-9 ||
              name.bottom > edge.bottom + 1e-9;
            if (isOut) problems.push('cut off');
          }
          for (const problem of problems) {
            wrong.push(`${problem}: ${a.x},${a.y} ${b.x},${b.y} ${first} ${second}`);
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(700);
    expect(wrong.slice(0, 5).concat(String(wrong.length))).toEqual(['0']);
    // On a phone, the longest names are as wide as six cells. Beside an edge, one can only be as far
    // from both bots, above or below them.
    expect(unclear / checked).toBeLessThanOrEqual(stage.width < 400 ? 0.15 : 0);
  });
}

it('covers no more than a quarter of the energy that a bot has just taken', () => {
  const { camera } = testArena();
  let most = 0;
  for (const stage of STAGES) {
    const cell = fit(camera, stage);
    const [left, top] = [camera.left * cell, -camera.top * cell];
    for (const a of open) {
      for (const b of open) {
        if (a === b || Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) > 2) continue;
        const situation = situationOf(stateOf(a, b), { camera, stage, cell });
        for (const [first, second] of WIDTHS) {
          const names = placeNames(
            () => situation,
            [
              { width: first, height: HEIGHT },
              { width: second, height: HEIGHT },
            ],
          ).after(0);
          for (const taker of [a, b]) {
            const { x, y } = project(camera, placeOf(taker), stage);
            // Its middle rises at the right of the bot, from the middle of its body.
            for (const up of [0.45, 0.62, 0.8]) {
              const middle = { x: left + x + 0.78 * cell, y: top + y - up * cell };
              const points = GEM.map((point) => ({
                x: middle.x + point.x * cell,
                y: middle.y + point.y * cell,
              }));
              const isCovered = (point: Offset) =>
                names.some((name) => distanceTo(name, point) === 0);
              expect(isCovered(middle)).toBe(false);
              most = Math.max(most, points.filter(isCovered).length / points.length);
            }
          }
        }
      }
    }
  }
  expect(most).toBeLessThan(0.25);
});
