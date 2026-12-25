import { isWonByEnergy, matchEventSchema, type MatchEvent } from '@bot-arena/contracts';
import { matchFixtures } from '@bot-arena/contracts/fixtures';
import { describe, expect, it } from 'vitest';
import { accountOf, plainText, resultHeading, sentenceFor } from './account.ts';
import type { Cast } from './cast.ts';
import { at, testLog, type TestTurn } from './testMatch.ts';

const names = { A: 'Hunter', B: 'Sentry' };
const yours: Cast = { names, you: 'A' };
const casts: Cast[] = [yours, { names, you: 'B' }, { names }];

interface Field {
  safeParse: (value: unknown) => { success: boolean };
}

/** Every event that the contract allows, with each number at its lowest and highest. */
function allEvents(): MatchEvent[] {
  return matchEventSchema.options.flatMap(({ shape }) => {
    let events: Record<string, unknown>[] = [{}];
    for (const [key, field] of Object.entries<Field>(shape)) {
      const values = valuesOf(field);
      events = events.flatMap((event) => values.map((value) => ({ ...event, [key]: value })));
    }
    return events.map((event) => matchEventSchema.parse(event));
  });
}

/** What a field can be, asked from its own schema, so that a new option is never missed. */
function valuesOf(field: Field): unknown[] {
  const inner = 'unwrap' in field ? (field.unwrap as () => typeof field)() : field;
  const listed =
    'options' in inner
      ? inner.options
      : 'values' in inner
        ? [...(inner.values as Set<unknown>)]
        : null;
  const values = [...((listed as unknown[] | null) ?? [0, 3]), null];
  const allowed = values.filter((value) => field.safeParse(value).success);
  if (allowed.length === 0) throw new Error('This test doesn’t know how to fill a new field.');
  return allowed;
}

const before = testLog({ A: at(5, 5, 'north'), B: at(5, 4, 'south') }, [
  { events: [] },
]).initialState;

describe('every event and reason in the contract', () => {
  // Energy decides only for a winner: the log's schema refuses anything else.
  const events = allEvents().filter(
    (event) => event.type !== 'match-end' || event.winner !== null || !isWonByEnergy(event.reason),
  );
  it.each([...new Set(events.map(({ type }) => type))])('has a sentence: %s', (type) => {
    for (const event of events.filter((option) => option.type === type)) {
      for (const cast of casts) {
        for (const logVersion of [1, 2] as const) {
          const context = { events: [event], before, logVersion };
          const text = plainText(sentenceFor(event, context, cast) ?? []);
          expect(text, JSON.stringify(event)).toMatch(/^[A-Z].*\.$/);
          expect(text).not.toMatch(/undefined|null|NaN|\[object|-/);
        }
      }
    }
  });

  it('has a sentence of its own for each reason', () => {
    const byReason = new Map<string, string>();
    for (const event of events) {
      if (!('reason' in event) || ('bot' in event && event.bot === 'B')) continue;
      const winner = 'winner' in event ? String(event.winner) : '';
      const context = { events: [event], before, logVersion: 2 as const };
      const text = plainText(sentenceFor(event, context, yours) ?? []);
      byReason.set(`${event.type} ${event.reason} ${winner}`, text);
    }
    expect(byReason.size).toBe(16);
    expect(new Set(byReason.values()).size).toBe(16);
  });
});

/** The account of one turn, after which the match ends in a draw at the turn limit. */
const told = (turn: TestTurn, cast = yours) => {
  const log = testLog({ A: at(5, 5, 'north'), B: at(5, 4, 'south') }, [turn, { events: [] }]);
  return accountOf(log, 1, cast).map(plainText);
};

describe('a turn is told in the order it happened', () => {
  it.each<[string, TestTurn, string[]]>([
    [
      'the design’s: hit, then a move that failed',
      {
        events: [
          { type: 'shot', bot: 'B', x: 5, y: 5 },
          { type: 'hit', bot: 'A', health: 2 },
          { type: 'move-failed', bot: 'A', reason: 'occupied' },
        ],
      },
      [
        'Sentry shot you for 1 damage.',
        'You tried to move, but Sentry was in the way. The turn was wasted.',
      ],
    ],
    [
      'hit, then moved away onto energy',
      {
        events: [
          { type: 'shot', bot: 'B', x: 5, y: 5 },
          { type: 'hit', bot: 'A', health: 2 },
          { type: 'move', bot: 'A', x: 5, y: 4 },
          { type: 'pickup', bot: 'A', x: 5, y: 4, health: 3 },
        ],
      },
      [
        'Sentry shot you for 1 damage.',
        'You moved north.',
        'You picked up energy and now have 3 health.',
      ],
    ],
    [
      'both hit each other',
      {
        events: [
          { type: 'shot', bot: 'A', x: 5, y: 4 },
          { type: 'shot', bot: 'B', x: 5, y: 5 },
          { type: 'hit', bot: 'A', health: 2 },
          { type: 'hit', bot: 'B', health: 2 },
        ],
      },
      ['Sentry shot you for 1 damage.', 'You shot Sentry for 1 damage.'],
    ],
    [
      'one missed and the other hit',
      {
        events: [
          { type: 'shot', bot: 'A', x: 5, y: 1 },
          { type: 'shot', bot: 'B', x: 5, y: 5 },
          { type: 'hit', bot: 'A', health: 2 },
        ],
      },
      ['You shot, but hit nothing.', 'Sentry shot you for 1 damage.'],
    ],
    [
      'both tried to enter one cell',
      {
        events: [
          { type: 'move-failed', bot: 'A', reason: 'same-cell' },
          { type: 'move-failed', bot: 'B', reason: 'same-cell' },
        ],
      },
      [
        'You tried to move, but Sentry tried to enter the same cell. The turn was wasted.',
        'Sentry tried to move, but you tried to enter the same cell. The turn was wasted.',
      ],
    ],
    [
      'both idled',
      {
        events: [
          { type: 'idle', bot: 'A', reason: 'instruction-limit' },
          { type: 'idle', bot: 'B', reason: 'script-ended' },
        ],
      },
      [
        'Your script ran 100 instructions without reaching an action, so you did nothing.',
        'Sentry’s script had ended, so it did nothing.',
      ],
    ],
  ])('%s', (_, turn, expected) => {
    expect(told(turn)).toEqual(expected);
  });
});

it('calls both bots by name if neither is the viewer’s', () => {
  const { log } = matchFixtures['full-match'];
  const text = log.turns.flatMap(({ turn }) => accountOf(log, turn, { names }).map(plainText));
  expect(text.join(' ')).not.toMatch(/\byou/i);
  expect(text.join(' ')).toMatch(/Hunter.*Sentry/);
});

it('says at the start that nothing has happened', () => {
  expect(accountOf(matchFixtures['full-match'].log, 0, yours).map(plainText)).toEqual([
    'The bots are in place. Nothing has happened yet.',
  ]);
});

describe('the end', () => {
  const place = { A: at(5, 5, 'north', 1), B: at(5, 4, 'south', 1) };
  const both: MatchEvent[] = [
    { type: 'hit', bot: 'A', health: 0 },
    { type: 'hit', bot: 'B', health: 0 },
  ];
  it.each<[MatchEvent[], 'A' | 'B' | null, 'destroyed' | 'turn-limit', Cast, string, string]>([
    [
      [both[0] as MatchEvent],
      'B',
      'destroyed',
      yours,
      'You lost to Sentry on turn 1',
      'Sentry shot you for 1 damage. You were destroyed, so Sentry won.',
    ],
    [
      [both[1] as MatchEvent],
      'A',
      'destroyed',
      yours,
      'You beat Sentry on turn 1',
      'You shot Sentry for 1 damage. Sentry was destroyed, so you won.',
    ],
    [
      both,
      null,
      'destroyed',
      yours,
      'You drew with Sentry on turn 1',
      'Sentry shot you for 1 damage. You shot Sentry for 1 damage. Both bots were destroyed, so it’s a draw.',
    ],
    [
      [],
      null,
      'turn-limit',
      { names },
      'Hunter and Sentry drew on turn 1',
      'The turn limit was reached with equal health, so it’s a draw.',
    ],
    [
      [],
      'B',
      'turn-limit',
      { names },
      'Sentry beat Hunter on turn 1',
      'Sentry won with more health at the turn limit.',
    ],
    [
      [],
      'A',
      'turn-limit',
      { names, you: 'B' },
      'You lost to Hunter on turn 1',
      'Hunter won with more health at the turn limit.',
    ],
  ])('%#', (events, winner, reason, cast, heading, account) => {
    const log = testLog(place, [{ events }], { winner, reason });
    expect(plainText(resultHeading(log, cast))).toBe(heading);
    expect(accountOf(log, 1, cast).map(plainText).join(' ')).toBe(account);
  });

  it.each<['A' | 'B', 'destroyed-energy' | 'turn-limit-energy', Cast, string, string]>([
    [
      'A',
      'destroyed-energy',
      yours,
      'You beat Sentry on turn 1, with more energy',
      'Both bots were destroyed. You had taken more energy, so you won.',
    ],
    [
      'B',
      'turn-limit-energy',
      yours,
      'You lost to Sentry on turn 1, with less energy',
      'The turn limit was reached with equal health. Sentry had taken more energy, so it won.',
    ],
    [
      'B',
      'destroyed-energy',
      { names },
      'Sentry beat Hunter on turn 1, with more energy',
      'Both bots were destroyed. Sentry had taken more energy, so it won.',
    ],
    [
      'A',
      'turn-limit-energy',
      { names },
      'Hunter beat Sentry on turn 1, with more energy',
      'The turn limit was reached with equal health. Hunter had taken more energy, so it won.',
    ],
  ])('says that energy decided it: %s, %s', (winner, reason, cast, heading, account) => {
    const log = testLog(place, [{ events: [] }], { winner, reason });
    expect(plainText(resultHeading(log, cast))).toBe(heading);
    expect(accountOf(log, 1, cast).map(plainText)).toEqual([account]);
  });

  it.each([
    ['destroyed', 'Both bots were destroyed, and both had taken equal energy, so it’s a draw.'],
    [
      'turn-limit',
      'The turn limit was reached with equal health, and both bots had taken equal energy, so it’s a draw.',
    ],
  ] as const)(
    'says of a draw that energy was equal, but only from log version 2: %s',
    (reason, now) => {
      const draw = { winner: null, reason };
      expect(accountOf(testLog(place, [{ events: [] }], draw, 2), 1, yours).map(plainText)).toEqual(
        [now],
      );
      // An old match with energy taken by one bot alone, which was still a draw.
      const pickup: MatchEvent = { type: 'pickup', bot: 'A', x: 5, y: 5, health: 3 };
      const old = accountOf(testLog(place, [{ events: [pickup] }], draw, 1), 1, yours).map(
        plainText,
      );
      expect(old.at(-1)).toMatch(/so it’s a draw\.$/);
      expect(old.at(-1)).not.toMatch(/energy/);
    },
  );
});

it('tells both shots before it says that only one bot was destroyed', () => {
  const place = { A: at(5, 5, 'north', 1), B: at(5, 4, 'south', 3) };
  const events: MatchEvent[] = [
    { type: 'hit', bot: 'A', health: 0 },
    { type: 'hit', bot: 'B', health: 2 },
  ];
  const log = testLog(place, [{ events }], { winner: 'B', reason: 'destroyed' });
  expect(accountOf(log, 1, yours).map(plainText)).toEqual([
    'Sentry shot you for 1 damage.',
    'You shot Sentry for 1 damage.',
    'You were destroyed, so Sentry won.',
  ]);
});
