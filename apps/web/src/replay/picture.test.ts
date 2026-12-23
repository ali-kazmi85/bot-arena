import { matchFixtures } from '@bot-arena/contracts/fixtures';
import { expect, it } from 'vitest';
import { pictureOf } from './picture.ts';
import { SPEEDS, TURN_MS, type Speed } from './playback.ts';
import { at, testLog, testTrace, type TestTurn } from './testMatch.ts';
import { turnView } from './turnView.ts';
import { phaseOf } from './viewer.ts';

const FRAME_MS = 1000 / 60;

/** Both bots do everything that can be repeated on every turn: they scan, use radar, shoot and hit. */
const TURNS = 24;
const energy = [
  { x: 5, y: 7 },
  { x: 0, y: 0 },
  { x: 11, y: 11 },
  { x: 0, y: 11 },
];
const facingEachOther = (count: (turn: number) => TestTurn) =>
  testLog(
    { A: at(5, 5, 'east'), B: at(9, 5, 'west'), pickups: energy },
    Array.from({ length: TURNS }, (_, index) => count(index)),
  );
const volley: TestTurn = {
  events: [
    { type: 'shot', bot: 'A', x: 9, y: 5 },
    { type: 'shot', bot: 'B', x: 5, y: 5 },
    { type: 'hit', bot: 'A', health: 2 },
    { type: 'hit', bot: 'B', health: 2 },
  ],
};
const oneSided = (bot: 'A' | 'B'): TestTurn => {
  const [x, other] = bot === 'A' ? ([9, 'B'] as const) : ([5, 'A'] as const);
  return {
    events: [
      { type: 'shot', bot, x, y: 5 },
      { type: 'hit', bot: other, health: 2 },
    ],
  };
};
const idle: TestTurn = { events: [{ type: 'idle', bot: 'A', reason: 'script-ended' }] };
const stopped: TestTurn = {
  events: [
    { type: 'move-failed', bot: 'A', reason: 'wall' },
    { type: 'move-failed', bot: 'B', reason: 'wall' },
  ],
};
const sensing = {
  A: testTrace(
    'A',
    Array.from({ length: TURNS }, () => [
      { node: 1, sensor: 'radar', result: 'ahead' } as const,
      { node: 2, sensor: 'scan', result: 'enemy', x: 9, y: 5 } as const,
    ]),
  ),
};

/** For every frame, the things on the screen: each kind of effect at its place, and each part of it. */
function framesOf(log: ReturnType<typeof testLog>, speed: Speed, isStill: boolean) {
  const frames: Set<string>[] = [];
  const views = log.turns.map(({ turn }) => turnView({ log, traces: sensing }, turn));
  for (let time = 0; time < (views.length * TURN_MS) / speed; time += FRAME_MS) {
    const played = (time * speed) / TURN_MS;
    const view = views[Math.floor(played)];
    if (!view) break;
    const { effects, sensors } = pictureOf(view, phaseOf(isStill ? 1 : played % 1, speed));
    const lit = new Set<string>();
    for (const effect of effects) {
      if (effect.type === 'shot') {
        // The cells that the beam is over, whoever fired it.
        const way = effect.facing === 'east' ? 1 : -1;
        for (let far = 0.5; far < effect.length; far += 1) {
          lit.add(`beam ${Math.round(effect.from.x + way * far)}`);
        }
      } else if (effect.type === 'hit') lit.add(`hit ${effect.at.x}`);
      else if (effect.type === 'move-failed') lit.add(`bar ${effect.at.x}`);
    }
    for (const sensor of sensors) {
      if (sensor.type === 'scan') for (const { x } of sensor.cells) lit.add(`scan ${x}`);
      else for (let arc = 0; arc < sensor.count; arc += 1) lit.add(`arc ${arc}`);
    }
    frames.push(lit);
  }
  return frames;
}

it.each(SPEEDS)('nothing flashes three times in a second at %sx, whatever the bots do', (speed) => {
  const matches: ((turn: number) => TestTurn)[] = [
    () => volley,
    (turn) => oneSided(turn % 2 ? 'A' : 'B'),
    (turn) => (turn % 2 ? volley : idle),
    (turn) => (turn % 3 ? volley : stopped),
    () => stopped,
  ];
  for (const match of matches) {
    for (const isStill of [false, true]) {
      const frames = framesOf(facingEachOther(match), speed, isStill);
      const things = new Set(frames.flatMap((frame) => [...frame]));
      expect(things.size).toBeGreaterThan(1);
      for (const thing of things) {
        // A flash is one time off and one time on, in either order.
        const changes = frames.map((frame, index) =>
          index > 0 && frame.has(thing) !== frames[index - 1]?.has(thing) ? 1 : 0,
        );
        for (let from = 0; from < frames.length; from += 1) {
          const second = changes.slice(from, from + 59).reduce<number>((sum, one) => sum + one, 0);
          expect(second, `${thing} from frame ${from}`).toBeLessThan(6);
        }
      }
    }
  }
});

it.each(SPEEDS)('each effect is on the screen, whole, for long enough at %sx', (speed) => {
  const log = testLog({ A: at(5, 5, 'east'), B: at(5, 6, 'south'), pickups: energy }, [
    {
      events: [
        { type: 'shot', bot: 'A', x: 10, y: 5 },
        { type: 'hit', bot: 'B', health: 2 },
        { type: 'move', bot: 'B', x: 5, y: 7 },
        { type: 'pickup', bot: 'B', x: 5, y: 7, health: 3 },
      ],
      B: at(5, 7, 'south'),
      pickups: energy.slice(1),
    },
    { events: [{ type: 'move-failed', bot: 'B', reason: 'wall' }] },
  ]);
  const traces = {
    A: testTrace('A', [
      [
        { node: 1, sensor: 'radar', result: 'behind' },
        { node: 2, sensor: 'scan', result: 'empty', x: 10, y: 5 },
      ],
      [],
    ]),
  };
  const times = new Map<string, number>();
  const turnMs = TURN_MS / speed;
  for (const turn of [1, 2]) {
    const view = turnView({ log, traces }, turn);
    const { effects, sensors } = pictureOf(view, phaseOf(1, speed));
    for (let time = 0; time < turnMs; time += 1) {
      const now = pictureOf(view, phaseOf(time / turnMs, speed));
      effects.forEach((effect) => {
        const same = now.effects.find(({ type }) => type === effect.type);
        if (!same) return;
        // A gem counts from when it can be seen, and the rest once they are whole.
        if (effect.type === 'shot' && JSON.stringify(same) !== JSON.stringify(effect)) return;
        times.set(effect.type, (times.get(effect.type) ?? 0) + 1);
      });
      sensors.forEach((sensor, index) => {
        if (JSON.stringify(now.sensors[index]) !== JSON.stringify(sensor)) return;
        times.set(sensor.type, (times.get(sensor.type) ?? 0) + 1);
      });
    }
  }
  const share = { shot: 0.7, hit: 0.7, scan: 0.7, radar: 0.7, pickup: 0.5, 'move-failed': 1 };
  if (speed >= 2) Object.assign(share, { shot: 1, hit: 1, scan: 1, radar: 1 });
  expect(times.size).toBe(6);
  for (const [type, part] of Object.entries(share)) {
    expect(Math.abs((times.get(type) ?? 0) - part * turnMs), type).toBeLessThanOrEqual(1);
    expect(times.get(type), type).toBeGreaterThanOrEqual(99);
  }
});

it('is the logged state at the end of every turn, at any speed', () => {
  for (const { log } of Object.values(matchFixtures)) {
    log.turns.forEach(({ turn, state }) => {
      const view = turnView({ log, traces: {} }, turn);
      const [first, ...others] = SPEEDS.map((speed) => pictureOf(view, phaseOf(1, speed)));
      for (const other of others) expect(other).toEqual(first);
      expect(first?.pickups).toEqual(state.pickups);
      first?.bots.forEach(({ angle, ...bot }, index) => {
        const { facing, ...logged } = state.bots[index === 0 ? 0 : 1];
        expect(bot).toEqual(logged);
        expect(angle).toBe({ north: 0, east: 90, south: 180, west: 270 }[facing]);
      });
    });
  }
});
