import { arena1, GRID_SIZE, type EventLog } from '@bot-arena/contracts';
import { playMatch } from '@bot-arena/engine';
import { builtInPrograms } from '@bot-arena/script';
import { expect, it } from 'vitest';
import { generatedMatches } from '../../../../packages/engine/test/generated.ts';
import { createCamera, fit, stand } from './arena3d/camera.ts';
import { situationOf } from './arena3d/labels.ts';
import { ORBITS } from './arena3d/testArena.ts';
import type { Angle } from './cameraModel.ts';
import { gridSituation, type GridRoom } from './gridLabels.ts';
import { between, placeNames, type Box, type Situation, type Size } from './labels.ts';
import { stateAt } from './openReplay.ts';
import { at, testLog } from './testMatch.ts';

const HEIGHT = 27;
const sizes = (a: number, b: number): [Size, Size] => [
  { width: a, height: HEIGHT },
  { width: b, height: HEIGHT },
];
/** “You” and “Sentry” with their health on the 2D grid, and two of the longest names. */
const SHORT = [68, 90] as const;
const LONG = [187, 187] as const;

/** The 2D grid on a phone, in a small window and in a big one: a cell, and the room beside the grid. */
const ROOMS = [
  [358 / 12, 16],
  [320 / 12, 200],
  [36, 213],
  [54, 190],
] as const;
const roomFor = ([cell, side]: (typeof ROOMS)[number], names: readonly [number, number]) => ({
  cell,
  stage: {
    ...{ left: -side, right: GRID_SIZE * cell + side },
    ...{ top: -40, bottom: GRID_SIZE * cell + 40 },
  },
  names: sizes(...names),
});

const overlaps = (a: Box, b: Box) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

type Two = readonly [Box, Box];
const isClear = (names: Two, bots: Two) =>
  !overlaps(...names) && !names.some((name) => bots.some((bot) => overlaps(name, bot)));
const isInside = ({ left, top, right, bottom }: Box, stage: Box) =>
  left >= stage.left &&
  top >= stage.top &&
  right <= stage.right + 1e-9 &&
  bottom <= stage.bottom + 1e-9;

const isAtEdge = ({ left, top, right, bottom }: Box, stage: Box) =>
  Math.min(left - stage.left, top - stage.top, stage.right - right, stage.bottom - bottom) < 1;

it('keeps names on the 2D grid apart, inside, off the bots and out of the rays of a hit, for every pair of cells', () => {
  const cells = Array.from({ length: GRID_SIZE ** 2 }, (_, index) => ({
    x: index % GRID_SIZE,
    y: Math.floor(index / GRID_SIZE),
  })).filter(({ x, y }) => !arena1.walls.some((wall) => wall.x === x && wall.y === y));
  const wrong: string[] = [];
  for (const measured of ROOMS) {
    for (const names of [SHORT, LONG, [SHORT[0], LONG[1]] as const]) {
      const room = roomFor(measured, names);
      for (const a of cells) {
        for (const b of cells) {
          if (a === b) continue;
          const log = { initialState: { bots: [a, b], pickups: [] } } as unknown as EventLog;
          const situation = gridSituation(log, 0, room);
          const places = placeNames(() => situation, room.names)(0);
          // The rays end 0.68 cells from the middle, and half of their width is 0.045.
          const bots = [a, b].map(({ x, y }) => ({
            left: (x + 0.5 - 0.725) * room.cell,
            right: (x + 0.5 + 0.725) * room.cell,
            top: (y + 0.5 - 0.725) * room.cell,
            bottom: (y + 0.5 + 0.725) * room.cell,
          })) as [Box, Box];
          const isFine =
            isClear(places, bots) && places.every((name) => isInside(name, room.stage));
          if (!isFine) wrong.push([room.cell, ...names, a.x, a.y, b.x, b.y].join(' '));
        }
      }
    }
  }
  expect(wrong.slice(0, 5).concat(String(wrong.length))).toEqual(['0']);
});

/** Matches of many kinds. In those of the built-in bots, the bots are often close to each other. */
const programs = Object.values(builtInPrograms);
const logs = [
  ...generatedMatches.slice(0, 60).map((match) => playMatch(match).log),
  ...programs.flatMap((A, first) =>
    programs.flatMap((B, second) =>
      [0, 1, 2].map(
        (seed) =>
          playMatch({ map: arena1, seed: `00${first}${second}0${seed}`, scripts: { A, B } }).log,
      ),
    ),
  ),
];

/** The arena in 3D, from overhead or an angle. */
function in3D(stage: Size, names: [number, number], angle?: Angle) {
  const camera = createCamera();
  if (angle) stand(camera, angle);
  const cell = fit(camera, stage, angle?.tilt);
  return {
    names: sizes(...names),
    situation: (log: EventLog, turn: number) =>
      situationOf(stateAt(log, turn), { camera, stage, cell, orbit: angle?.tilt }),
  };
}
const inGrid = (room: GridRoom) => ({
  names: room.names,
  situation: (log: EventLog, turn: number) => gridSituation(log, turn, room),
});
const views = {
  'from overhead': in3D({ width: 860, height: 480 }, [30, 52]),
  'from overhead with long names': in3D({ width: 860, height: 480 }, [150, 150]),
  'from overhead on a phone': in3D({ width: 390, height: 418 }, [30, 52]),
  'from overhead on a phone with long names': in3D({ width: 390, height: 418 }, [150, 150]),
  ...Object.fromEntries(
    ORBITS.map((angle, index) => [
      `from orbit ${index}`,
      in3D({ width: 860, height: 480 }, [30, 52], angle),
    ]),
  ),
  'on the 2D grid': inGrid(roomFor(ROOMS[2], SHORT)),
  'on the 2D grid with long names': inGrid(roomFor(ROOMS[2], LONG)),
  'on the 2D grid on a phone': inGrid(roomFor(ROOMS[0], SHORT)),
  'on the 2D grid on a phone with long names': inGrid(roomFor(ROOMS[0], LONG)),
};

/** Where a name is, from its bot. */
const offsetOf = (name: Box, bot: Box) => [name.left - bot.left, name.top - bot.top] as const;

for (const [view, { names, situation }] of Object.entries(views)) {
  it(`never covers anything after a turn of a real match, and moves a name around its bot only if it has to, ${view}`, () => {
    let [turns, moments, met, needless] = [0, 0, 0, 0];
    for (const log of logs) {
      const placed = placeNames((turn) => situation(log, turn), names);
      let last: { names: Two; now: Situation } | null = null;
      for (let turn = 0; turn <= log.turns.length; turn += 1) {
        const [boxes, now] = [placed(turn), situation(log, turn)];
        turns += 1;
        expect(isClear(boxes, now.bots), `turn ${turn} of ${log.seed}`).toBe(true);
        expect(boxes.every((name) => isInside(name, now.stage))).toBe(true);
        if (last) {
          const { names: from, now: before } = last;
          // On the way there, two names meet only for a moment, if at all.
          for (let step = 1; step < 10; step += 1) {
            const [a, b] = [0, 1].map((index) =>
              between(from[index as 0 | 1], boxes[index as 0 | 1], step / 10),
            ) as [Box, Box];
            // The letters are 4 pixels from the top and the bottom.
            const inner = { ...a, top: a.top + 4, bottom: a.bottom - 4 };
            moments += 1;
            if (overlaps(inner, { ...b, top: b.top + 4, bottom: b.bottom - 4 })) met += 1;
          }
          for (const index of [0, 1] as const) {
            const [x, y] = offsetOf(from[index], before.bots[index]);
            const [toX, toY] = offsetOf(boxes[index], now.bots[index]);
            if (Math.hypot(toX - x, toY - y) < 1) continue;
            // Along the edge, it's as near to its place as it can be.
            if (isAtEdge(from[index], before.stage) || isAtEdge(boxes[index], now.stage)) continue;
            // The same place as before would have been in the way, or not inside.
            const { left, top } = now.bots[index];
            const stayed = {
              ...{ left: left + x, right: left + x + names[index].width },
              ...{ top: top + y, bottom: top + y + names[index].height },
            };
            const isBlocked =
              now.bots.some((bot) => overlaps(stayed, bot)) ||
              overlaps(stayed, boxes[index === 0 ? 1 : 0]) ||
              now.energy.some((gem) => overlaps(stayed, gem)) ||
              !isInside(stayed, now.stage);
            if (!isBlocked) needless += 1;
          }
        }
        last = { names: boxes, now };
      }
    }
    expect(turns).toBeGreaterThan(5000);
    expect(met / moments).toBeLessThan(0.005);
    // A few go on to a place that is better for the other name, or on the way.
    expect(needless / turns).toBeLessThan(0.02);
  });
}

it('gives the same places whatever comes later, and however a turn is reached', () => {
  const room = roomFor(ROOMS[2], SHORT);
  const [log] = logs.filter(({ turns }) => turns.length > 60);
  if (!log) throw new Error('There is no long match.');
  const placesOf = (match: EventLog) =>
    placeNames((turn) => gridSituation(match, turn, room), room.names);
  const [forwards, jumping, early] = [
    placesOf(log),
    placesOf(log),
    placesOf({ ...log, turns: log.turns.slice(0, 30) }),
  ];
  const all = Array.from({ length: 31 }, (_, turn) => forwards(turn));
  expect([30, 4, 17, 0].map(jumping)).toEqual([30, 4, 17, 0].map((turn) => all[turn]));
  expect(early(30)).toEqual(all[30]);
});

it('keeps a name where it is while bots pass far from each other', () => {
  const room = roomFor(ROOMS[2], SHORT);
  const log = testLog(
    { A: at(0, 5), B: at(9, 5) },
    [6, 7, 6, 5, 4, 5, 6].map((y) => ({
      events: [{ type: 'move' as const, bot: 'B' as const, x: 9, y }],
      B: at(9, y),
    })),
  );
  const placed = placeNames((turn) => gridSituation(log, turn, room), room.names);
  const offsets = Array.from({ length: 8 }, (_, turn) =>
    placed(turn).map((name, index) => {
      const bot = gridSituation(log, turn, room).bots[index as 0 | 1];
      return offsetOf(name, bot).map(Math.round);
    }),
  );
  for (const offset of offsets) expect(offset).toEqual(offsets[0]);
});
