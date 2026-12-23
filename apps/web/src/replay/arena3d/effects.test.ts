import {
  cellSchema,
  facingSchema,
  GRID_SIZE,
  type BotId,
  type Cell,
  type EventLog,
  type Facing,
  type MatchEvent,
  type Trace,
} from '@bot-arena/contracts';
import { matchFixtures } from '@bot-arena/contracts/fixtures';
import { Mesh, type BufferGeometry, type Material, type Object3D, type Vector3 } from 'three';
import { expect, it } from 'vitest';
import { STEP } from '../grid.ts';
import { stateAt } from '../openReplay.ts';
import { pictureOf } from '../picture.ts';
import { SPEEDS, type Speed } from '../playback.ts';
import { at, testLog, testTrace, type TestTurn } from '../testMatch.ts';
import { turnView } from '../turnView.ts';
import { phaseOf } from '../viewer.ts';
import { fit, project } from './camera.ts';
import { linesOf, readArena } from './readArena.ts';
import { named, ORBITS, testArena, token as valueOf } from './testArena.ts';

/*
 * What an effect in the scene says, measured from its shapes, against the log and the trace
 * themselves. `turnView` and `pictureOf` are what is tested here, so neither is used to know better.
 */

type Traces = Partial<Record<BotId, Trace>>;
type Arena = ReturnType<typeof testArena>;
type Effects = ReturnType<typeof readArena>['effects'];

const token = (name: string) => valueOf(`--color-${name}`).trim();
const show = (
  arena: Arena,
  log: EventLog,
  traces: Traces,
  turn: number,
  progress = 1,
  speed: Speed = 1,
) => {
  arena.draw(pictureOf(turnView({ log, traces }, turn), phaseOf(progress, speed)));
  return readArena(arena.scene, arena.camera, token);
};
const near = (a: Cell, b: Cell, far = 0.1) => Math.hypot(a.x - b.x, a.y - b.y) <= far;
const along = ({ x, y }: Cell, facing: Facing, far: number) => ({
  x: x + STEP[facing].x * far,
  y: y + STEP[facing].y * far,
});
const facings = facingSchema.options;
const turned = (facing: Facing, result: string) => {
  const quarters = ['ahead', 'right', 'behind', 'left'].indexOf(result);
  return facings[(facings.indexOf(facing) + quarters) % 4] ?? facing;
};
const sorted = (cells: Cell[]) => cells.map(({ x, y }) => `${x},${y}`).sort();

/** Checks every effect of a turn that is over. */
function check(shown: Effects, log: EventLog, traces: Traces, turn: number, yellow: BotId) {
  const { events } = log.turns[turn - 1] ?? { events: [] };
  const [before, after] = [stateAt(log, Math.max(turn - 1, 0)), stateAt(log, turn)];
  const start = (bot: BotId) => before.bots[bot === 'A' ? 0 : 1];
  const end = (bot: BotId) => after.bots[bot === 'A' ? 0 : 1];
  const other = (bot: BotId) => (bot === 'A' ? 'B' : 'A');
  const colorOf = (bot: BotId) => token(bot === yellow ? 'you' : 'opponent');
  const of = <T extends MatchEvent['type']>(type: T) =>
    (events as MatchEvent[]).filter(
      (event): event is Extract<MatchEvent, { type: T }> => event.type === type,
    );

  const shots = of('shot');
  expect(shown.shots).toHaveLength(shots.length);
  for (const { bot, x, y } of shots) {
    const from = start(bot);
    const isHit = of('hit').some((hit) => hit.bot !== bot);
    // From the shooter's edge up to the other bot's, or to the far side of the last cell.
    const [first, last] = [
      along(from, from.facing, 0.34),
      along({ x, y }, from.facing, isHit ? -0.34 : 0.5),
    ];
    const beam = shown.shots.find(({ color }) => color === colorOf(bot));
    expect(beam && near(beam.from, first), `start of ${bot}’s shot`).toBe(true);
    expect(beam && near(beam.to, last), `end of ${bot}’s shot`).toBe(true);
  }

  const hits = of('hit').map(({ bot }) => {
    const { x, y } = end(bot);
    return { color: colorOf(other(bot)), at: { x, y }, rays: 8 };
  });
  expect(shown.hits).toEqual(hits);

  const bars = of('move-failed');
  expect(shown.bars).toHaveLength(bars.length);
  bars.forEach(({ bot }, index) => {
    const { facing } = start(bot);
    const edge = along(end(bot), facing, 0.45);
    const { from, to } = shown.bars[index] ?? { from: edge, to: edge };
    expect(near({ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }, edge, 0.05)).toBe(true);
    // Across the way that the bot wanted to go.
    const isAcross = STEP[facing].x === 0 ? from.y === to.y : from.x === to.x;
    expect(isAcross && Math.hypot(to.x - from.x, to.y - from.y) > 0.8).toBe(true);
  });

  expect(shown.energy).toHaveLength(of('pickup').length);
  of('pickup').forEach(({ bot, x, y }, index) => {
    expect(end(bot)).toMatchObject({ x, y });
    // Beside the bot's right edge on the screen, at the height of its head.
    const place = shown.energy[index]?.find(({ id }) => id === bot);
    expect(place?.across).toBeCloseTo(0.78, 1);
    expect(place?.up).toBeGreaterThan(0.7);
    expect(place?.up).toBeLessThan(1);
  });

  const cells = new Map<string, Cell[]>();
  const sides = new Set<string>();
  for (const bot of ['A', 'B'] as const) {
    const { x, y, facing } = start(bot);
    for (const step of traces[bot]?.turns[turn - 1]?.steps ?? []) {
      if (!('sensor' in step)) continue;
      if (step.sensor === 'radar') {
        sides.add(`${x},${y} ${turned(facing, step.result)}`);
        continue;
      }
      const far = Math.abs(step.x - x) + Math.abs(step.y - y) - (step.result === 'enemy' ? 1 : 0);
      const line = Array.from({ length: Math.max(far, 0) }, (_, index) =>
        along({ x, y }, facing, index + 1),
      );
      cells.set(`${bot} ${step.x},${step.y}`, line);
    }
  }
  expect(sorted(shown.lit)).toEqual(sorted([...cells.values()].flat()));
  const radars = shown.radars.map(({ from, side }) => `${from.x},${from.y} ${side}`);
  expect(radars.sort()).toEqual([...sides].sort());
  for (const { arcs } of shown.radars) expect(arcs).toEqual([0.62, 0.95, 1.28]);
}

for (const [name, { log, traces }] of Object.entries(matchFixtures)) {
  it(`shows every effect of ${name} on its turn, where the log and the traces have it`, () => {
    for (const yellow of ['A', 'B'] as const) {
      const arena = testArena(yellow);
      const seen: Traces[] = [traces, { A: traces.A }, {}];
      for (const visible of seen) {
        const last = log.turns.length;
        const turns = Array.from({ length: last + 1 }, (_, turn) => turn);
        // Forwards, backwards and by jumps, each time from the middle of some other turn.
        const mixed = turns.map((turn) => (turn * 7) % (last + 1));
        for (const turn of [...turns, ...turns.toReversed(), ...mixed]) {
          const { state, effects } = show(arena, log, visible, turn);
          expect(state).toEqual(stateAt(log, turn));
          check(effects, log, visible, turn, yellow);
          show(arena, log, visible, ((turn * 5) % last) + 1, ((turn * 13) % 20) / 20, 4);
        }
      }
    }
  });
}

/** The ends of all the lines that can be seen in something. */
function linePoints(parent: Object3D | undefined): Vector3[] {
  const points: Vector3[] = [];
  parent?.traverseVisible((object) => {
    if (object instanceof Mesh && 'isLineSegments2' in object) {
      points.push(...linesOf(object).flat());
    }
  });
  return points;
}
const idle: TestTurn = { events: [{ type: 'idle', bot: 'A', reason: 'script-ended' }] };

/** Turns in every direction that the fixtures may not have, with both bots doing the same at once. */
function* everyDirection(): Generator<{ log: EventLog; traces: Traces }> {
  const [a, b] = [
    { x: 3, y: 6 },
    { x: 8, y: 7 },
  ];
  for (const [index, facing] of facings.entries()) {
    const back = turned(facing, 'behind');
    const reach = (from: Cell, way: Facing, far: number) => along(from, way, far);
    const lined = reach(a, facing, 2);
    const turns: TestTurn[] = [0, 1, 2].map((far) => ({
      events: [
        { type: 'shot', bot: 'A', ...reach(a, facing, far) },
        { type: 'shot', bot: 'B', ...reach(b, back, far) },
      ],
    }));
    turns.push(
      {
        events: [
          { type: 'move-failed', bot: 'A', reason: 'wall' },
          { type: 'move-failed', bot: 'B', reason: 'wall' },
        ],
        B: at(lined.x, lined.y, back),
      },
      {
        events: [
          { type: 'shot', bot: 'A', ...lined },
          { type: 'shot', bot: 'B', ...a },
          { type: 'hit', bot: 'A', health: 0 },
          { type: 'hit', bot: 'B', health: 0 },
        ],
        A: at(a.x, a.y, facing, 0),
        B: at(lined.x, lined.y, back, 0),
      },
    );
    const start = { A: at(a.x, a.y, facing), B: at(b.x, b.y, back) };
    const result = (['ahead', 'right', 'behind', 'left'] as const)[index] ?? 'ahead';
    const scan = (from: Cell, way: Facing, far: number) =>
      ({ node: 2, sensor: 'scan', result: 'empty', ...reach(from, way, far) }) as const;
    const radar = { node: 1, sensor: 'radar', result } as const;
    yield {
      log: testLog(start, turns, { winner: null, reason: 'destroyed' }),
      traces: {
        A: testTrace('A', [[radar, scan(a, facing, 2), scan(a, facing, 1)], [], [radar], [], []]),
        B: testTrace('B', [[scan(b, back, 2)], [radar], [], [radar], []]),
      },
    };
  }
}

it('shows effects in every direction, also of both bots at once', () => {
  const arena = testArena();
  let count = 0;
  for (const { log, traces } of everyDirection()) {
    for (let turn = 0; turn <= log.turns.length; turn += 1) {
      const { effects } = show(arena, log, traces, turn);
      check(effects, log, traces, turn, 'A');
      count += effects.shots.length + effects.bars.length + effects.hits.length;
      // Two beams between the same bots are beside each other.
      const [first, second] = effects.shots;
      if (turn === 5 && first && second) {
        expect(Math.hypot(first.from.x - second.to.x, first.from.y - second.to.y)).toBeCloseTo(
          0.18,
          1,
        );
      }
    }
  }
  expect(count).toBe(4 * 12);
});

const energy = [
  { x: 5, y: 2 },
  { x: 0, y: 0 },
  { x: 11, y: 11 },
  { x: 0, y: 11 },
];
/** Bot A shoots bot B, which moves east and takes energy there, and then can't move on. */
const chase = testLog({ A: at(4, 5, 'north'), B: at(4, 2, 'east'), pickups: energy }, [
  {
    events: [
      { type: 'shot', bot: 'A', x: 4, y: 2 },
      { type: 'hit', bot: 'B', health: 2 },
      { type: 'move', bot: 'B', x: 5, y: 2 },
      { type: 'pickup', bot: 'B', x: 5, y: 2, health: 3 },
    ],
    B: at(5, 2, 'east', 3),
    pickups: energy.slice(1),
  },
  {
    events: [
      { type: 'turn', bot: 'A', facing: 'west' },
      { type: 'move-failed', bot: 'B', reason: 'wall' },
    ],
    A: at(4, 5, 'west'),
  },
]);
const chaseTraces = {
  A: testTrace('A', [
    [
      { node: 1, sensor: 'radar', result: 'ahead' },
      { node: 2, sensor: 'scan', result: 'enemy', x: 4, y: 2 },
    ],
    [],
  ]),
};

it('plays a turn in order: sensors and the shot, the hit, the move, and the energy', () => {
  const arena = testArena();
  const look = (progress: number, turn = 1) => show(arena, chase, chaseTraces, turn, progress);
  const B = (progress: number, turn = 1) => look(progress, turn).state.bots[1];

  const started = look(0);
  expect(started.state).toEqual(chase.initialState);
  expect(started.effects).toMatchObject({ shots: [], hits: [], energy: [], lit: [] });
  const halfway = look(0.2).effects;
  expect(halfway.lit).toEqual([{ x: 4, y: 4 }]);
  expect(halfway.radars).toEqual([{ from: { x: 4, y: 5 }, side: 'north', arcs: [0.62, 0.95] }]);
  expect(halfway.shots[0]?.from).toEqual({ x: 4, y: 4.66 });
  expect(halfway.shots[0]?.to.y).toBeCloseTo(4.66 - (2.32 * 2) / 3, 1);
  expect(halfway.hits).toEqual([]);

  const landed = look(0.31);
  expect(landed.effects.hits).toMatchObject([{ at: { x: 4, y: 2 } }]);
  expect(landed.state.bots[1]).toMatchObject({ x: 4, y: 2 });
  expect(landed.state.pickups).toHaveLength(4);

  // The burst goes with the bot. The energy is taken as it comes over the edge of the cell.
  const between = look(0.49);
  expect(between.state.bots[1]?.x).toBeGreaterThan(4.3);
  expect(between.state.bots[1]?.x).toBeLessThan(4.5);
  expect(between.effects.hits[0]?.at.x).toBe(between.state.bots[1]?.x);
  expect(between.state.pickups).toHaveLength(4);
  expect(between.effects.energy).toEqual([]);
  const entered = look(0.52);
  expect(entered.state.bots[1]?.x).toBeGreaterThan(4.5);
  expect(entered.state.pickups).toHaveLength(3);
  expect(entered.effects.energy).toHaveLength(1);
  const height = (progress: number) => look(progress).effects.energy[0]?.[1]?.up ?? 0;
  expect(height(0.8)).toBeGreaterThan(height(0.6) + 0.1);
  expect(B(0.75)).toMatchObject({ x: 5, y: 2 });

  // The other turns meanwhile, and a bot that can't move leans towards the bar and comes back.
  expect(look(0.5, 2).bots[0]?.angle).toBeCloseTo(-45, 0);
  const leaning = look(0.5, 2);
  expect(leaning.state.bots[1]?.x).toBeCloseTo(5.1, 2);
  expect(leaning.effects.bars[0]?.from.x).toBeCloseTo(5.43, 1);
  expect(B(0.7, 2)).toMatchObject({ x: 5, y: 2 });
});

it('changes the health when the hit lands, and again when the energy is taken', () => {
  const log = testLog({ A: at(2, 2, 'east'), B: at(6, 2, 'west') }, [
    {
      A: at(2, 2, 'east', 2),
      events: [
        { type: 'shot', bot: 'B', x: 2, y: 2 },
        { type: 'hit', bot: 'A', health: 2 },
      ],
    },
  ]);
  const arena = testArena();
  const health = (match: EventLog, bot: 0 | 1) =>
    [0, 0.29, 0.3, 0.49, 0.5, 1].map(
      (progress) => show(arena, match, {}, 1, progress).state.bots[bot]?.health,
    );
  expect(health(log, 0)).toEqual([3, 3, 2, 2, 2, 2]);
  // Bot B is hit and then takes energy.
  expect(health(chase, 1)).toEqual([3, 3, 2, 2, 3, 3]);
});

for (const angle of [undefined, ...ORBITS]) {
  const from = angle ? `at ${angle.turn.toFixed(1)} and ${angle.tilt.toFixed(1)}` : 'overhead';
  it(`shows all of an effect in every corner, in a place of any size, from ${from}`, () => {
    const corners = [0, GRID_SIZE - 1].flatMap((x) => [0, GRID_SIZE - 1].map((y) => ({ x, y })));
    const arena = testArena();
    if (angle) arena.orbit(angle);
    for (const size of [
      { width: 1180, height: 660 },
      { width: 1000, height: 1200 },
      { width: 796, height: 380 },
      { width: 640, height: 320 },
      { width: 360, height: 388 },
    ]) {
      const cell = fit(arena.camera, size, angle?.tilt);
      for (const { x, y } of corners) {
        for (const facing of facings) {
          // The other bot is always on a side where there are cells.
          const beside = along({ x, y }, facing, 1);
          const side = cellSchema.safeParse(beside).success ? facing : turned(facing, 'behind');
          const view = turnView(
            { log: testLog({ A: at(x, y), B: at(5, 5) }, [idle]), traces: {} },
            1,
          );
          const picture = pictureOf(
            {
              ...view,
              effects: [
                { type: 'hit', bot: 'A', by: 'B', health: 2 },
                { type: 'move-failed', bot: 'A', facing },
                { type: 'pickup', bot: 'A', cell: { x, y } },
              ],
              sensors: [{ type: 'radar', bot: 'A', from: { x, y }, side }],
            },
            phaseOf(1, 1),
          );
          arena.draw(picture);
          const points = linePoints(arena.scene.getObjectByName('effects'));
          expect(points.length).toBeGreaterThan(100);
          // Lines are wider than their points.
          const edge = 0.09 * cell;
          for (const point of points) {
            const seen = project(arena.camera, point, size);
            expect(seen.x).toBeGreaterThan(edge);
            expect(seen.x).toBeLessThan(size.width - edge);
            expect(seen.y).toBeGreaterThan(edge);
            expect(seen.y).toBeLessThan(size.height - edge);
          }
        }
      }
    }
  });
}

it('draws the rays of a hit under the bots, a shot over them, and arrows and health on top', () => {
  const arena = testArena();
  show(arena, chase, chaseTraces, 1);
  const orderOf = (name: string, of: Object3D = arena.scene) => {
    // Three.js asks the closest group that a thing is in.
    let object: Object3D | null = named(of, name);
    while (object && !('isGroup' in object)) object = object.parent;
    return object?.renderOrder ?? 0;
  };
  for (const id of ['A', 'B']) {
    const bot = named(arena.scene, `bot-${id}`);
    const body = orderOf('body', bot);
    for (const under of ['wall', 'scan', 'radar', 'hit']) expect(orderOf(under)).toBeLessThan(body);
    for (const over of ['shot', 'move-failed', 'gem']) {
      expect(orderOf(over)).toBeGreaterThan(body);
      for (const top of ['arrow', 'health']) {
        expect(orderOf(top, bot)).toBeGreaterThan(orderOf(over));
      }
    }
  }
});

it('uses its objects again, and frees them all', () => {
  const arena = testArena();
  const count = () => {
    const parts = new Set<BufferGeometry | Material>();
    let objects = 0;
    arena.scene.traverse((object) => {
      objects += 1;
      if (!(object instanceof Mesh)) return;
      const { geometry, material } = object as Mesh<BufferGeometry, Material>;
      parts.add(geometry).add(material);
    });
    return { objects, parts };
  };
  const { log, traces } = matchFixtures['full-match'];
  const all = new Set<BufferGeometry | Material>();
  const playAll = () => {
    for (let turn = 1; turn <= log.turns.length; turn += 1) {
      for (const speed of SPEEDS) {
        for (const progress of [0, 0.2, 0.4, 0.6, 1]) {
          show(arena, log, traces, turn, progress, speed);
          for (const part of count().parts) all.add(part);
        }
      }
    }
    return count().objects;
  };
  const objects = playAll();
  const parts = all.size;
  expect(playAll()).toBe(objects);
  expect(all.size).toBe(parts);
  const freed = new Set<unknown>();
  for (const part of all) {
    (part as BufferGeometry).addEventListener('dispose', () => freed.add(part));
  }
  arena.dispose();
  expect(freed).toEqual(all);
});
