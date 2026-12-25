import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { matchFixtures } from '../fixtures/index.ts';
import {
  arena1,
  endReasonSchema,
  eventLogSchema,
  mapSchema,
  programSchema,
  traceSchema,
} from '../src/index.ts';
import type { EventLog, MatchTurn } from '../src/index.ts';
import { prdExample } from './helpers.ts';

// Takes valid documents and breaks every part of them in turn, so each mutation must be rejected.

type Container = Record<string, unknown>;
const { log, traces, scripts } = matchFixtures['instruction-limit'];
const documents: [string, z.ZodType, unknown][] = [
  ["the PRD's AST", programSchema, JSON.parse(prdExample('AST'))],
  ['Hunter', programSchema, scripts.B],
  ['the map', mapSchema, arena1],
  ['a log with idle turns and pickups', eventLogSchema, log],
  ['a log with failed moves', eventLogSchema, matchFixtures['move-failures'].log],
  ['a log won by energy', eventLogSchema, matchFixtures['energy-mutual-destruction'].log],
  ['a trace', traceSchema, traces.B],
];

const wrongValues: unknown[] = [
  ...[null, undefined, true, -1, 1.5, 1e9, NaN, Infinity, 10n],
  ...['', ' ', '1', 'x', 'é', 'A\0', 'move ', 'text', 'x'.repeat(10_000)],
  ...[[], [null], {}, { x: 1 }],
];
// Values that are right for these fields. Everything else in `wrongValues` is wrong everywhere.
const isEmptyList = (value: unknown) => Array.isArray(value) && value.length === 0;
function mayBeValid(path: string, value: unknown) {
  if (/(^|\.)(body|walls|steps)$|turns\.\d+\.state\.pickups$/.test(path)) return isEmptyList(value);
  if (path.endsWith('else')) return value === null || isEmptyList(value);
  return path.endsWith('count') && value === null;
}

function* containers(value: unknown, path: string[] = []): Generator<[Container, string[]]> {
  if (typeof value !== 'object' || value === null) return;
  yield [value as Container, path];
  for (const [key, child] of Object.entries(value)) yield* containers(child, [...path, key]);
}

describe.each(documents)('%s', (_, schema, original) => {
  const document = structuredClone(original);
  const parts = [...containers(document)];
  const accepts = () => schema.safeParse(document).success;

  it('is valid to begin with', () => {
    expect(accepts()).toBe(true);
  });

  it('is rejected without any one of its fields', () => {
    const accepted: string[] = [];
    for (const [part, path] of parts) {
      if (Array.isArray(part)) continue;
      for (const [key, value] of Object.entries(part)) {
        Reflect.deleteProperty(part, key);
        if (accepts()) accepted.push([...path, key].join('.'));
        part[key] = value;
      }
    }
    expect(accepted).toEqual([]);
  });

  it('is rejected with an extra field anywhere', () => {
    const accepted: string[] = [];
    for (const [part, path] of parts) {
      if (Array.isArray(part)) continue;
      for (const key of [
        'extra',
        'script',
        'node',
        'result',
        'é',
        '',
        '__proto__',
        'constructor',
      ]) {
        if (Object.hasOwn(part, key)) continue;
        Object.defineProperty(part, key, { value: 1, enumerable: true, configurable: true });
        if (accepts()) accepted.push([...path, key].join('.'));
        Reflect.deleteProperty(part, key);
      }
    }
    expect(accepted).toEqual([]);
  });

  it('is rejected with a wrong value anywhere', () => {
    const accepted: string[] = [];
    for (const [part, path] of parts) {
      for (const [key, value] of Object.entries(part)) {
        const here = [...path, key].join('.');
        for (const wrong of wrongValues) {
          if (mayBeValid(here, wrong)) continue;
          part[key] = wrong;
          if (accepts()) accepted.push(`${here} = ${String(wrong)}`);
        }
        part[key] = value;
      }
    }
    expect(accepted).toEqual([]);
  });
});

describe('an event log', () => {
  const turnAt = (value: EventLog, index: number) => value.turns.at(index) as MatchTurn;

  it.each<[string, (value: EventLog) => unknown]>([
    ['a missing turn', (v) => v.turns.splice(3, 1)],
    ['turns out of order', (v) => v.turns.reverse()],
    ['a repeated turn number', (v) => (turnAt(v, 4).turn = 4)],
    ['another number of turns in its result', (v) => (v.result.turns = 13)],
    ['another winner in its result', (v) => (v.result.winner = 'A')],
    ['no winner in its result', (v) => (v.result.winner = null)],
    ['another end reason in its result', (v) => (v.result.reason = 'turn-limit')],
    ['no match-end event', (v) => turnAt(v, -1).events.pop()],
    [
      'a match-end event before the last turn',
      (v) => {
        turnAt(v, 2).events.push({ type: 'match-end', winner: 'B', reason: 'destroyed' });
      },
    ],
    ['a turn without events', (v) => (turnAt(v, 2).events = [])],
    ['bot B before bot A', (v) => turnAt(v, 0).events.reverse()],
    [
      'a move before a shot',
      (v) => {
        turnAt(v, 2).events.push({ type: 'shot', bot: 'A', x: 1, y: 1 });
      },
    ],
    ['a repeated event', (v) => turnAt(v, 1).events.unshift(...turnAt(v, 1).events.slice(0, 1))],
    [
      'a move that both works and fails',
      (v) => {
        turnAt(v, 1).events.splice(1, 0, { type: 'move-failed', bot: 'B', reason: 'wall' });
      },
    ],
    ['its bots the wrong way round', (v) => v.initialState.bots.reverse()],
    ['three pickups at the start', (v) => v.initialState.pickups.pop()],
    ['five pickups', (v) => turnAt(v, 0).state.pickups.push(...v.initialState.pickups.slice(1))],
    ['4 health', (v) => (turnAt(v, 0).state.bots[0].health = 4)],
    ['a cell outside the grid', (v) => (turnAt(v, 0).state.bots[0].x = 12)],
  ])('is rejected with %s', (_, change) => {
    const changed = structuredClone(log);
    change(changed);
    expect(eventLogSchema.safeParse(changed).success).toBe(false);
  });

  // Every version with every reason and winner, whatever the match says otherwise.
  it('can be won by energy only from version 2 on, and never without a winner', () => {
    const accepted = [1, 2].flatMap((logVersion) =>
      endReasonSchema.options.flatMap((reason) =>
        (['A', 'B', null] as const).flatMap((winner) => {
          const changed = structuredClone(log);
          Object.assign(changed, { logVersion });
          Object.assign(changed.result, { winner, reason });
          Object.assign(turnAt(changed, -1).events.at(-1) ?? {}, { winner, reason });
          return eventLogSchema.safeParse(changed).success
            ? `${logVersion} ${reason} ${winner}`
            : [];
        }),
      ),
    );
    const before = ['destroyed', 'turn-limit'].flatMap((reason) =>
      ['A', 'B', null].map((winner) => `${reason} ${winner}`),
    );
    const byEnergy = ['destroyed-energy', 'turn-limit-energy'].flatMap((reason) =>
      ['A', 'B'].map((winner) => `${reason} ${winner}`),
    );
    expect(accepted).toEqual([
      ...before.map((ending) => `1 ${ending}`),
      ...[...before, ...byEnergy].map((ending) => `2 ${ending}`),
    ]);
  });

  it('is rejected with 201 turns', () => {
    const long = structuredClone(matchFixtures['turn-limit-draw'].log);
    const last = turnAt(long, -1);
    turnAt(long, -1).events = turnAt(long, 0).events;
    long.turns.push({
      ...last,
      turn: 201,
      events: [...(matchFixtures['turn-limit-draw'].log.turns.at(-1)?.events ?? [])],
    });
    long.result.turns = 201;
    expect(eventLogSchema.safeParse(long).success).toBe(false);
  });

  it.each([
    ['seed', ['8F3A2C', '8f3a2', '8f3a2c0', '8f3a2g', '8f3a2c\n', ' 8f3a2c', '８f3a2c', 0x8f3a2c]],
    [
      'engineVersion',
      ['1', '1.0', '1.0.0.0', 'v1.0.0', '01.0.0', '1.0.0-move', '1.0.0\n', '1.0.10000'],
    ],
    ['mapId', ['arena-2', 'Arena-1', '../arena-1', 'toString']],
    ['logVersion', [0, 3, 1.5, '1', '2', null, [2]]],
  ])('is rejected with a malformed %s', (field, values) => {
    const accepted = values.filter((v) => eventLogSchema.safeParse({ ...log, [field]: v }).success);
    expect(accepted).toEqual([]);
  });
});

describe('a trace', () => {
  const parse = (steps: unknown[]) =>
    traceSchema.safeParse({ traceVersion: 1, bot: 'A', turns: [{ turn: 1, steps }] }).success;

  it('holds at most 100 steps a turn', () => {
    const steps = Array.from({ length: 101 }, () => ({ node: 1 }));
    expect([parse(steps.slice(1)), parse(steps)]).toEqual([true, false]);
  });

  it.each([
    { node: 0 },
    { node: 501 },
    { node: 1, sensor: 'scan', result: 'left', x: 1, y: 1 },
    { node: 1, sensor: 'scan', result: 'empty' },
    { node: 1, sensor: 'scan', result: 'wall', x: 12, y: 1 },
    { node: 1, sensor: 'radar', result: 'left', x: 1, y: 1 },
    { node: 1, sensor: 'radar', result: 'wall' },
    { node: 1, sensor: 'scan', x: 1, y: 1 },
    { node: 1, result: 'wall' },
  ])('is rejected with the step %j', (step) => {
    expect(parse([step])).toBe(false);
  });

  it('is rejected with turns out of order', () => {
    const turns = [2, 1].map((turn) => ({ turn, steps: [] }));
    expect(traceSchema.safeParse({ traceVersion: 1, bot: 'A', turns }).success).toBe(false);
  });
});

// A list without a limit reports a problem per item, and enough of those overflow the stack.
describe('a list of 200,000 items is rejected with a short error', () => {
  const [first] = log.turns;
  const [cell] = arena1.walls;
  const withFirst = (changes: object) => ({ ...log, turns: [{ ...first, ...changes }] });
  const cases: [string, z.ZodType, unknown, (list: unknown[]) => unknown][] = [
    ['walls', mapSchema, cell, (walls) => ({ ...arena1, walls })],
    ['log turns', eventLogSchema, first, (turns) => ({ ...log, turns })],
    ['events', eventLogSchema, first?.events[0], (events) => withFirst({ events })],
    [
      'pickups',
      eventLogSchema,
      cell,
      (pickups) => withFirst({ state: { ...first?.state, pickups } }),
    ],
    [
      'starting pickups',
      eventLogSchema,
      cell,
      (pickups) => ({ ...log, initialState: { ...log.initialState, pickups } }),
    ],
    [
      'bots',
      eventLogSchema,
      log.initialState.bots[0],
      (bots) => ({ ...log, initialState: { ...log.initialState, bots } }),
    ],
    ['trace turns', traceSchema, traces.B.turns[0], (turns) => ({ ...traces.B, turns })],
    [
      'trace steps',
      traceSchema,
      { node: 1 },
      (steps) => ({ ...traces.B, turns: [{ turn: 1, steps }] }),
    ],
    ['statements', programSchema, { id: 1, type: 'move' }, (body) => ({ astVersion: 1, body })],
    [
      'branches',
      programSchema,
      { condition: { id: 2, sensor: 'scan', value: 'wall' }, body: [] },
      (branches) => ({ astVersion: 1, body: [{ id: 1, type: 'if', branches, else: null }] }),
    ],
  ];

  it.each(cases)('%s', (_, schema, item, wrap) => {
    for (const content of [item, null]) {
      const input = wrap(Array.from({ length: 200_000 }, () => content));
      let issues: unknown[] = [];
      expect(() => {
        issues = schema.safeParse(input).error?.issues ?? [];
      }).not.toThrow();
      expect(issues.length).toBeGreaterThan(0);
      expect(issues.length).toBeLessThan(5);
    }
  });
});
