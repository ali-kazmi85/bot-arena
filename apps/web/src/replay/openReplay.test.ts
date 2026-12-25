import { MAX_INSTRUCTIONS, MAX_TURNS, type MatchEvent, type TraceStep } from '@bot-arena/contracts';
import { matchFixtures } from '@bot-arena/contracts/fixtures';
import { describe, expect, it } from 'vitest';
import type { Cast } from './cast.ts';
import { openReplay } from './openReplay.ts';
import { at, testLog, testTrace } from './testMatch.ts';

const { log, traces } = matchFixtures['move-failures'];
const DAMAGED = /damaged or incomplete/;
const UNSUPPORTED = /Reload the page to get the latest version/;
const WRONG_TRACE = /sensor readings don’t fit this match/;
const names = { A: 'Hunter', B: 'Sentry' };
const cast: Cast = { names, you: 'A' };

describe.each(Object.entries(matchFixtures))('%s', (_, fixture) => {
  it('opens with the traces it was given, and only those', () => {
    expect(openReplay(fixture.log, { cast })).toEqual({
      replay: { log: fixture.log, traces: {}, scripts: {} },
      problem: null,
    });
    const opened = openReplay(fixture.log, {
      cast: { names, you: 'B' },
      traces: { B: fixture.traces.B },
    });
    expect(opened.replay?.traces).toEqual({ B: fixture.traces.B });
    expect(opened.problem).toBeNull();
  });
});

const last = log.turns.length - 1;
it.each<[string, unknown, RegExp]>([
  ['nothing', undefined, DAMAGED],
  ['null', null, DAMAGED],
  ['text', JSON.stringify(log), DAMAGED],
  ['a list', [log], DAMAGED],
  ['an empty object', {}, DAMAGED],
  ['a later format', { ...log, logVersion: 3 }, UNSUPPORTED],
  ['a later format with other contents', { logVersion: 7, frames: [] }, UNSUPPORTED],
  ['a map from a later release', { ...log, mapId: 'arena-2' }, UNSUPPORTED],
  ['a version that is text', { ...log, logVersion: '1' }, DAMAGED],
  ['no version', { ...log, logVersion: undefined }, DAMAGED],
  ['a log that ends early', { ...log, turns: log.turns.slice(0, 5) }, DAMAGED],
  ['a log of version 2 without turns', { ...log, logVersion: 2, turns: [] }, DAMAGED],
  [
    'a log that ends early, with its count changed too',
    { ...log, turns: log.turns.slice(0, 5), result: { ...log.result, turns: 5 } },
    DAMAGED,
  ],
  ['no turns', { ...log, turns: [], result: { ...log.result, turns: 0 } }, DAMAGED],
  ['a turn left out', { ...log, turns: log.turns.toSpliced(3, 1) }, DAMAGED],
  ['a turn twice', { ...log, turns: log.turns.toSpliced(3, 0, log.turns[3] as never) }, DAMAGED],
  ['more turns than allowed', { ...log, turns: Array(MAX_TURNS + 1).fill(log.turns[0]) }, DAMAGED],
  ['an extra field', { ...log, script: 'move' }, DAMAGED],
  ['another winner', { ...log, result: { ...log.result, winner: 'B' } }, DAMAGED],
  ['a missing last turn', { ...log, turns: log.turns.with(last, null as never) }, DAMAGED],
])('explains why it can’t show %s', (_, value, problem) => {
  const opened = openReplay(value, { cast });
  expect(opened.replay).toBeNull();
  expect(opened.problem).toMatch(problem);
});

it('never throws, and shows no log with a part missing or of a wrong type', () => {
  // Every place in the log, one at a time, with every kind of wrong value.
  const wrong = [undefined, null, -1, 1.5, 1e9, NaN, '', ' ', '<b>é</b>', true, [], {}];
  let count = 0;
  const visit = (value: unknown, replace: (part: unknown) => unknown) => {
    for (const other of wrong) {
      if (JSON.stringify(other) === JSON.stringify(value)) continue;
      count += 1;
      const { replay, problem } = openReplay(replace(other), { cast });
      expect([replay, typeof problem]).toEqual([null, 'string']);
    }
    if (typeof value !== 'object' || value === null) return;
    for (const [key, part] of Object.entries(value)) {
      visit(part, (changed) =>
        replace(
          Array.isArray(value) ? value.with(Number(key), changed) : { ...value, [key]: changed },
        ),
      );
    }
  };
  // No pickups are left, because an empty list of them is one of the values.
  const short = testLog({ A: at(1, 1), B: at(2, 2) }, [
    {
      events: [
        { type: 'shot', bot: 'A', x: 1, y: 0 },
        { type: 'move', bot: 'B', x: 2, y: 1 },
      ],
      pickups: [],
    },
  ]);
  visit(short, (part) => part);
  expect(count).toBeGreaterThan(500);
});

describe('traces', () => {
  const own = traces.A;
  it.each<[string, unknown]>([
    ['null', null],
    ['a log', log],
    ['a later format', { ...own, traceVersion: 2 }],
    ['the other bot’s', traces.B],
    ['one from a longer match', matchFixtures['full-match'].traces.A],
    ['one from a shorter match', matchFixtures['mutual-destruction'].traces.A],
    ['one that ends early', { ...own, turns: own.turns.slice(0, 3) }],
    [
      'one whose scan went somewhere else',
      testTrace(
        'A',
        log.turns.map(() => [{ node: 1, sensor: 'scan', result: 'empty', x: 0, y: 0 }]),
      ),
    ],
  ])('shows the match without a wrong one, and says so: %s', (_, wrong) => {
    const opened = openReplay(log, { cast, traces: { A: wrong } });
    expect(opened.replay).toEqual({ log, traces: {}, scripts: {} });
    expect(opened.problem).toMatch(WRONG_TRACE);
  });
});

it('opens the biggest match there can be', () => {
  const events: MatchEvent[] = [
    { type: 'shot', bot: 'A', x: 1, y: 0 },
    { type: 'shot', bot: 'B', x: 1, y: 0 },
    { type: 'hit', bot: 'A', health: 3 },
    { type: 'hit', bot: 'B', health: 3 },
  ];
  const biggest = testLog(
    { A: at(1, 11), B: at(2, 11) },
    Array.from({ length: MAX_TURNS }, () => ({ events })),
  );
  const step: TraceStep = { node: 1, sensor: 'scan', result: 'empty', x: 1, y: 0 };
  const steps = Array.from({ length: MAX_TURNS }, () =>
    Array<TraceStep>(MAX_INSTRUCTIONS).fill(step),
  );
  const opened = openReplay(biggest, { cast, traces: { A: testTrace('A', steps) } });
  expect(opened.problem).toBeNull();
  expect(opened.replay?.log.turns).toHaveLength(MAX_TURNS);
});
