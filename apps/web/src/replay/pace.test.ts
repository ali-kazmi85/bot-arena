import type { MatchEvent } from '@bot-arena/contracts';
import { playMatch } from '@bot-arena/engine';
import { describe, expect, it } from 'vitest';
import { generatedMatches } from '../../../../packages/engine/test/generated.ts';
import { randomFrom } from '../../../../packages/script/test/helpers.ts';
import { LEAD_IN, openingTurn, pacesOf } from './pace.ts';
import { at, testLog } from './testMatch.ts';

const HIT: MatchEvent = { type: 'hit', bot: 'B', health: 2 };
const PICKUP: MatchEvent = { type: 'pickup', bot: 'A', x: 0, y: 0, health: 3 };
const QUIET: MatchEvent[] = [
  { type: 'shot', bot: 'A', x: 5, y: 5 },
  { type: 'move-failed', bot: 'B', reason: 'wall' },
];

/** A match with these events on these turns, and nothing worth seeing on the others. */
const logWith = (length: number, events: Record<number, MatchEvent>) =>
  testLog(
    { A: at(5, 5), B: at(6, 6) },
    Array.from({ length }, (_, index) => {
      const event = events[index + 1];
      return { events: event ? [event] : QUIET };
    }),
  );

/** One letter for each turn after the start: c for chosen, q for quiet and e for ending. */
const letters = (log: ReturnType<typeof logWith>) =>
  pacesOf(log)
    .slice(1)
    .map(([letter]) => letter)
    .join('');

describe('the pace of a match', () => {
  it.each<[string, number, Record<number, MatchEvent>, string]>([
    ['nothing at all', 12, {}, 'ccceeeeeeeee'],
    ['nothing in a short match', 5, {}, 'ccccc'],
    ['nothing, just long enough', 6, {}, 'ccceee'],
    ['a hit on the only turn', 1, { 1: HIT }, 'c'],
    ['a hit on the first turn', 8, { 1: HIT }, 'cceeeeee'],
    ['a hit on the last turn', 12, { 12: HIT }, 'cccqqqqqcccc'],
    ['a pickup counts too', 12, { 12: PICKUP }, 'cccqqqqqcccc'],
    ['a gap that is too short', 8, { 1: HIT, 8: HIT }, 'cccccccc'],
    ['a gap that is just long enough', 10, { 1: HIT, 9: HIT }, 'ccqqqc'.padEnd(10, 'c')],
    ['an end that is too short', 4, { 1: HIT }, 'cccc'],
    ['a gap and an end', 20, { 2: PICKUP, 12: HIT }, 'cccqqqqqccccceeeeeee'],
  ])('with %s', (_, length, events, expected) => {
    expect(letters(logWith(length, events))).toBe(expected);
  });

  it('keeps the chosen speed around every hit and pickup, in matches of every shape', () => {
    const random = randomFrom(132);
    const real = generatedMatches.slice(0, 60).map((match) => playMatch(match).log);
    const made = Array.from({ length: 300 }, () => {
      const length = 1 + random(200);
      const share = random(random(100) + 1);
      const turns = Array.from({ length }, (_, index) => index + 1);
      const some = turns.filter(() => random(100) < share);
      return logWith(
        length,
        Object.fromEntries(some.map((turn) => [turn, random(2) ? HIT : PICKUP])),
      );
    });
    const seen = new Set<string>();
    for (const log of [...real, ...made]) {
      const paces = pacesOf(log);
      expect(paces).toHaveLength(log.turns.length + 1);
      const eventful = log.turns.flatMap(({ turn, events }) =>
        events.some(({ type }) => type === 'hit' || type === 'pickup') ? [turn] : [],
      );
      const last = eventful.at(-1) ?? 0;
      for (const [turn, pace] of paces.entries()) {
        seen.add(pace);
        if (pace === 'chosen') continue;
        // The beginning has time too, up to the first event.
        if (turn <= LEAD_IN) expect(eventful[0]).toBeLessThan(turn);
        expect(eventful.filter((event) => event >= turn - 1 && event <= turn + LEAD_IN)).toEqual(
          [],
        );
        expect(pace).toBe(turn > last ? 'ending' : 'quiet');
      }
      // Nothing that is long and quiet stays slow.
      for (const run of letters(log).split(/[qe]+/)) {
        const events = eventful.length + 1;
        expect(run.length).toBeLessThanOrEqual(events * (LEAD_IN + 2 + 2) + LEAD_IN);
      }
    }
    expect([...seen].sort()).toEqual(['chosen', 'ending', 'quiet']);
  });
});

describe('where a match with a known result opens', () => {
  it.each<[string, number, Record<number, MatchEvent>, number]>([
    ['at the start without a hit', 200, {}, 0],
    ['at the start if there is only a pickup', 200, { 90: PICKUP }, 0],
    ['at the start if the first turn has a hit', 9, { 1: HIT }, 0],
    ['at the start if a hit comes too soon', 9, { 4: HIT }, 0],
    ['just after the start', 9, { 5: HIT }, 1],
    ['with three turns to go before the hit', 200, { 10: PICKUP, 60: HIT, 70: HIT }, 56],
    ['before a hit on the last turn', 200, { 200: HIT }, 196],
  ])('%s', (_, length, events, turn) => {
    expect(openingTurn(logWith(length, events))).toBe(turn);
  });
});
