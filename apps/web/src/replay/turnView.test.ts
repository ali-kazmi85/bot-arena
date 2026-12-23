import type { Facing, RadarResult, TraceStep } from '@bot-arena/contracts';
import { matchFixtures } from '@bot-arena/contracts/fixtures';
import { expect, it } from 'vitest';
import { cellsAhead } from './grid.ts';
import { openReplay, stateAt } from './openReplay.ts';
import { at, testLog, testTrace } from './testMatch.ts';
import { turnView } from './turnView.ts';

const { log } = matchFixtures['move-failures'];

it('gives every fixture’s logged states, whatever was looked at before', () => {
  for (const fixture of Object.values(matchFixtures)) {
    const replay = { log: fixture.log, traces: {} };
    const states = [fixture.log.initialState, ...fixture.log.turns.map(({ state }) => state)];
    states.forEach((state, turn) => {
      const view = turnView(replay, turn);
      expect(view.after).toEqual(state);
      expect(view.before).toEqual(states[Math.max(turn - 1, 0)]);
      expect(view.sensors).toEqual([]);
    });
  }
  expect(() => stateAt(log, log.turns.length + 1)).toThrow(RangeError);
});

it('reads a turn’s effects from its events', () => {
  // Hunter's move fails because Sentry is there, and Sentry shoots it.
  expect(turnView({ log, traces: {} }, 6).effects).toEqual([
    {
      type: 'shot',
      bot: 'B',
      from: { x: 6, y: 6 },
      to: { x: 5, y: 6 },
      facing: 'west',
      isHit: true,
    },
    { type: 'hit', bot: 'A', by: 'B' },
    { type: 'move-failed', bot: 'A', facing: 'east' },
  ]);
  const [miss] = turnView({ log, traces: {} }, 1).effects;
  expect(miss).toMatchObject({ type: 'shot', bot: 'A', isHit: false });
  const taken = turnView({ log: matchFixtures['instruction-limit'].log, traces: {} }, 1);
  expect(taken.effects.map(({ type, bot }) => type + bot)).toEqual(['pickupA', 'pickupB']);
});

it('has sensor effects for exactly the bots with a trace', () => {
  let count = 0;
  for (const fixture of Object.values(matchFixtures)) {
    const botsWith = (given: Parameters<typeof openReplay>[1]) => {
      const { replay } = openReplay(fixture.log, given);
      if (!replay) throw new Error('A fixture must open.');
      return fixture.log.turns.map(({ turn }) => turnView(replay, turn).sensors);
    };
    const [none, a, b, both] = [
      {},
      { A: fixture.traces.A },
      { B: fixture.traces.B },
      fixture.traces,
    ].map(botsWith);
    count += both?.flat().length ?? 0;
    expect(none?.flat()).toEqual([]);
    expect(a?.flat().filter(({ bot }) => bot !== 'A')).toEqual([]);
    expect(b?.flat().filter(({ bot }) => bot !== 'B')).toEqual([]);
    expect(both).toEqual(a?.map((sensors, index) => [...sensors, ...(b?.[index] ?? [])]));
  }
  expect(count).toBeGreaterThan(50);
});

const seen = (facing: Facing, steps: TraceStep[]) => {
  const start = { A: at(5, 5, facing), B: at(0, 0) };
  // The bot has turned away by the end of the turn, but its sensors read the start.
  const turn = { events: [], A: at(5, 5, 'south') };
  return turnView({ log: testLog(start, [turn]), traces: { A: testTrace('A', [steps]) } }, 1)
    .sensors;
};

it.each<[RadarResult, Facing, Facing]>([
  ['ahead', 'north', 'north'],
  ['right', 'north', 'east'],
  ['behind', 'east', 'west'],
  ['left', 'north', 'west'],
  ['right', 'west', 'north'],
])('puts radar %s of a bot facing %s on its %s side', (result, facing, side) => {
  const step: TraceStep = { node: 2, sensor: 'radar', result };
  const sensors = seen(facing, [step, { node: 1 }, step]);
  expect(sensors).toHaveLength(1);
  expect(sensors[0]).toMatchObject({ type: 'radar', bot: 'A', from: { x: 5, y: 5 }, side });
});

it('lights the cells a scan covered, but not the enemy’s or a blocked one', () => {
  const scan = (result: 'enemy' | 'energy' | 'empty' | 'wall', x: number) =>
    seen('east', [{ node: 1, sensor: 'scan', result, x, y: 5 }]);
  const cells = [
    { x: 6, y: 5 },
    { x: 7, y: 5 },
  ];
  expect(scan('empty', 7)).toEqual([{ type: 'scan', bot: 'A', cells }]);
  expect(scan('energy', 7)).toEqual([{ type: 'scan', bot: 'A', cells }]);
  expect(scan('enemy', 8)).toEqual([{ type: 'scan', bot: 'A', cells }]);
  expect(scan('enemy', 6)).toEqual([]);
  expect(scan('wall', 5)).toEqual([]);
});

it('finds the cells ahead only in a straight line', () => {
  expect(cellsAhead({ x: 3, y: 3 }, 'west', { x: 1, y: 3 })).toEqual([
    { x: 2, y: 3 },
    { x: 1, y: 3 },
  ]);
  expect(cellsAhead({ x: 3, y: 3 }, 'east', { x: 1, y: 3 })).toBeNull();
  expect(cellsAhead({ x: 3, y: 3 }, 'north', { x: 4, y: 1 })).toBeNull();
});
