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
import { between, distanceTo, placeNames, type Box, type Situation, type Size } from './labels.ts';
import { stateAt } from './openReplay.ts';
import { at, testLog } from './testMatch.ts';

const HEIGHT = 19;
const sizes = (a: number, b: number): [Size, Size] => [
  { width: a, height: HEIGHT },
  { width: b, height: HEIGHT },
];
/** “You” and “Sentry”, and two of the longest names. */
const SHORT = [30, 52] as const;
const LONG = [150, 150] as const;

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
const isInside = ({ left, top, right, bottom }: Box, stage: Box) =>
  left >= stage.left &&
  top >= stage.top &&
  right <= stage.right + 1e-9 &&
  bottom <= stage.bottom + 1e-9;

/** What is wrong with two names, if anything. */
function problemsOf(names: Two, { bots, stage }: Situation) {
  const problems = overlaps(...names) ? ['they meet'] : [];
  for (const index of [0, 1] as const) {
    const [name, bot, other] = [names[index], bots[index], bots[index === 0 ? 1 : 0]];
    const [own, others] = [distanceTo(name, bot), distanceTo(name, other)];
    if (others < own - 1e-6) problems.push('nearer to the other bot');
    if (own < bot.reach - 0.1 || others < other.reach - 0.1) problems.push('in the rays');
    if ([...bot.parts, ...other.parts].some((part) => overlaps(name, part))) {
      problems.push('over health or the upper rays');
    }
    if (!isInside(name, stage)) problems.push('cut off');
  }
  return problems;
}
/** Whether both names are clearly nearer to their own bots, and not just as near. */
const isClear = (names: Two, { bots: [a, b] }: Situation) =>
  distanceTo(names[0], b) > 1.19 * distanceTo(names[0], a) &&
  distanceTo(names[1], a) > 1.19 * distanceTo(names[1], b);

it('keeps names on the 2D grid by their own bots, apart, inside and out of the rays of a hit, for every pair of cells', () => {
  const cells = Array.from({ length: GRID_SIZE ** 2 }, (_, index) => ({
    x: index % GRID_SIZE,
    y: Math.floor(index / GRID_SIZE),
  })).filter(({ x, y }) => !arena1.walls.some((wall) => wall.x === x && wall.y === y));
  const wrong: string[] = [];
  for (const measured of ROOMS) {
    for (const names of [SHORT, LONG, [SHORT[0], LONG[1]] as const]) {
      const room = roomFor(measured, names);
      let [checked, unclear] = [0, 0];
      for (const a of cells) {
        for (const b of cells) {
          if (a === b) continue;
          const log = { initialState: { bots: [a, b], pickups: [] } } as unknown as EventLog;
          const situation = gridSituation(log, 0, room);
          const places = placeNames(() => situation, room.names).after(0);
          const problems = problemsOf(places, situation);
          // The rays end 0.68 cells from the middle, and half of their width is 0.045.
          for (const [index, name] of places.entries()) {
            for (const [which, { x, y }] of [a, b].entries()) {
              const middle = { x: (x + 0.5) * room.cell, y: (y + 0.5) * room.cell };
              const far = distanceTo(name, middle) / room.cell;
              if (far < 0.68) problems.push('in the rays');
              if (which === index && far > 0.75) problems.push('far from its bot');
            }
          }
          checked += 1;
          if (!isClear(places, situation)) unclear += 1;
          for (const problem of problems) {
            wrong.push([problem, room.cell, ...names, a.x, a.y, b.x, b.y].join(' '));
          }
        }
      }
      // On a phone, a name can be too wide to end between two bots in a corner. It's as near to both.
      const isTight = measured === ROOMS[0];
      expect(unclear / checked).toBeLessThanOrEqual(isTight ? 0.03 : 0);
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

/** From the middle of a bot to the middle of its name. */
const offsetOf = (name: Box, bot: { x: number; y: number }) => ({
  x: (name.left + name.right) / 2 - bot.x,
  y: (name.top + name.bottom) / 2 - bot.y,
});
const wayBetween = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y);

for (const [view, { names, situation }] of Object.entries(views)) {
  it(`keeps names by their own bots after every turn of a real match, and moves one around its bot only if it has to, ${view}`, () => {
    let [turns, moments, met, needless, unclear] = [0, 0, 0, 0, 0];
    for (const log of logs) {
      const placed = placeNames((turn) => situation(log, turn), names);
      let last: { names: Two; now: Situation } | null = null;
      for (let turn = 0; turn <= log.turns.length; turn += 1) {
        const [boxes, now] = [placed.after(turn), situation(log, turn)];
        turns += 1;
        expect(problemsOf(boxes, now), `turn ${turn} of ${log.seed}`).toEqual([]);
        if (!isClear(boxes, now)) unclear += 1;
        if (last) {
          const { names: from, now: before } = last;
          // On the way there, two names meet only for a moment, if at all.
          for (let step = 1; step < 10; step += 1) {
            const [a, b] = [0, 1].map((index) =>
              between(from[index as 0 | 1], boxes[index as 0 | 1], step / 10),
            ) as [Box, Box];
            moments += 1;
            if (overlaps(a, b)) met += 1;
          }
          for (const index of [0, 1] as const) {
            const was = offsetOf(from[index], before.bots[index]);
            if (wayBetween(was, offsetOf(boxes[index], now.bots[index])) < 18) continue;
            // The same place as before would have been in the way, or not clearly by its own bot.
            const { x, y } = now.bots[index];
            const { width, height } = names[index];
            const stayed = {
              ...{ left: x + was.x - width / 2, right: x + was.x + width / 2 },
              ...{ top: y + was.y - height / 2, bottom: y + was.y + height / 2 },
            };
            const both =
              index === 0 ? ([stayed, boxes[1]] as const) : ([boxes[0], stayed] as const);
            const isFine =
              problemsOf(both, now).length === 0 &&
              isClear(both, now) &&
              !now.energy.some((gem) => overlaps(stayed, gem));
            if (isFine) needless += 1;
          }
        }
        last = { names: boxes, now };
      }
    }
    expect(turns).toBeGreaterThan(5000);
    expect(met / moments).toBeLessThan(0.005);
    // A few go on to a place that is better for the other name, or nearer to its bot.
    expect(needless / turns).toBeLessThan(0.02);
    expect(unclear / turns).toBeLessThanOrEqual(view.includes('phone') ? 0.04 : 0);
  });
}

it('keeps names where they are around the bots while the camera turns, and by their own bots', () => {
  const stage = { width: 860, height: 480 };
  const [log] = logs.filter(({ turns }) => turns.length > 60);
  if (!log) throw new Error('There is no long match.');
  const camera = createCamera();
  const seenFrom = (degrees: number) => (turn: number) => {
    const angle = { turn: (degrees * Math.PI) / 180, tilt: ORBITS[0]?.tilt ?? 0 };
    stand(camera, angle);
    const cell = fit(camera, stage, angle.tilt);
    return situationOf(stateAt(log, turn), { camera, stage, cell, orbit: angle.tilt });
  };
  let [jumps, turnedBy] = [0, 0];
  for (let turn = 1; turn <= log.turns.length; turn += 7) {
    let places = placeNames(seenFrom(45), sizes(...SHORT));
    let last = places.after(turn).map((name, index) => {
      return offsetOf(name, seenFrom(45)(turn).bots[index as 0 | 1]);
    });
    for (let degrees = 46; degrees < 405; degrees += 1) {
      const seen = seenFrom(degrees);
      places = places.turned(turn, seen);
      const [names, situation] = [places.after(turn), seen(turn)];
      expect(problemsOf(names, situation), `turn ${turn}, ${degrees} degrees`).toEqual([]);
      const now = names.map((name, index) => offsetOf(name, situation.bots[index as 0 | 1]));
      now.forEach((offset, index) => {
        if (wayBetween(offset, last[index] ?? offset) > 18) jumps += 1;
      });
      last = now;
      turnedBy += 1;
    }
    // The turns after and before it are there too, and the turn itself stays as it is.
    const kept = places.after(turn);
    places.after(Math.min(turn + 5, log.turns.length));
    places.after(0);
    expect(places.after(turn)).toEqual(kept);
  }
  expect(turnedBy).toBeGreaterThan(5000);
  // Placed without regard to the angle before, they would jump 54 times.
  expect(jumps).toBeLessThan(10);
});

it('gives the same places whatever comes later, and however a turn is reached', () => {
  const room = roomFor(ROOMS[2], SHORT);
  const [log] = logs.filter(({ turns }) => turns.length > 60);
  if (!log) throw new Error('There is no long match.');
  const placesOf = (match: EventLog) =>
    placeNames((turn) => gridSituation(match, turn, room), room.names).after;
  const [forwards, jumping, early] = [
    placesOf(log),
    placesOf(log),
    placesOf({ ...log, turns: log.turns.slice(0, 30) }),
  ];
  const all = Array.from({ length: 31 }, (_, turn) => forwards(turn));
  expect([30, 4, 17, 0].map(jumping)).toEqual([30, 4, 17, 0].map((turn) => all[turn]));
  expect(early(30)).toEqual(all[30]);
});

it('gives the same places whatever size the same names were placed at before', () => {
  const log = testLog({ A: at(5, 5), B: at(6, 5) }, [{ events: [] }]);
  const names = sizes(...SHORT);
  for (const measured of [...ROOMS, ...ROOMS]) {
    const placesOf = (these: [Size, Size]) =>
      placeNames((turn) => gridSituation(log, turn, roomFor(measured, SHORT)), these).after(0);
    expect(placesOf(names)).toEqual(placesOf(sizes(...SHORT)));
  }
});

it('places only the turn on the screen and the one before it while the camera turns', () => {
  const room = roomFor(ROOMS[2], SHORT);
  const [log] = logs.filter(({ turns }) => turns.length > 60);
  if (!log) throw new Error('There is no long match.');
  const asked = new Set<number>();
  const seen = (turn: number) => {
    asked.add(turn);
    return gridSituation(log, turn, room);
  };
  const places = placeNames(seen, room.names);
  places.after(50);
  expect(asked.size).toBe(51);
  asked.clear();
  const turned = places.turned(50, seen);
  turned.after(49);
  turned.after(50);
  expect([...asked].sort()).toEqual([49, 50]);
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
  const placed = placeNames((turn) => gridSituation(log, turn, room), room.names).after;
  const offsets = Array.from({ length: 8 }, (_, turn) =>
    placed(turn).map((name, index) => {
      const bot = gridSituation(log, turn, room).bots[index as 0 | 1];
      const { x, y } = offsetOf(name, bot);
      return [Math.round(x), Math.round(y)];
    }),
  );
  for (const offset of offsets) expect(offset).toEqual(offsets[0]);
});
