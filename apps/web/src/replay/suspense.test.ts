import type { EventLog } from '@bot-arena/contracts';
import { playMatch } from '@bot-arena/engine';
import { expect, it } from 'vitest';
import { generatedMatches } from '../../../../packages/engine/test/generated.ts';
import { accountOf, plainText } from './account.ts';
import { keyMoments } from './moments.ts';
import { isTold, longTurn, momentsUntil, versusHeading } from './suspense.ts';

const names = { A: 'Hunter', B: 'Sentry' };
const cast = { names, you: 'A' as const };
const logs = generatedMatches.slice(0, 80).map((match) => playMatch(match).log);
const START = { hasActed: false, hasArrived: false };

const tell = (log: EventLog, turn: number, phase = START) =>
  accountOf(log, turn, cast, (event) => isTold(event, phase)).map(plainText);

it('names both bots in the heading, the viewer’s first', () => {
  const heading = (you?: 'A' | 'B') => plainText(versusHeading({ names, you }));
  expect(heading()).toBe('Hunter against Sentry');
  expect(heading('A')).toBe('Hunter against Sentry');
  expect(heading('B')).toBe('Sentry against Hunter');
});

it('has only the key moments that have been shown', () => {
  for (const log of logs) {
    const moments = keyMoments(log, cast);
    for (let seen = 0; seen <= log.turns.length; seen += 1) {
      const shown = momentsUntil(moments, seen);
      expect(shown).toEqual(moments.slice(0, shown.length));
      expect(shown.every(({ turn }) => turn <= seen)).toBe(true);
      expect(moments[shown.length]?.turn ?? Infinity).toBeGreaterThan(seen);
    }
  }
});

it('tells a hit, a pickup and the end only once they’re shown', () => {
  const counts = { hit: 0, pickup: 0, end: 0 };
  for (const log of logs) {
    for (const { turn, events } of log.turns) {
      const whole = accountOf(log, turn, cast).map(plainText);
      const [start, acted, arrived] = [
        tell(log, turn),
        tell(log, turn, { hasActed: true, hasArrived: false }),
        tell(log, turn, { hasActed: true, hasArrived: true }),
      ].map((account) => account.join(' '));
      const has = (type: string) => events.filter((event) => event.type === type).length;
      expect(start).not.toMatch(/ damage|picked up|destroyed|draw| won/);
      expect(acted?.match(/ damage/g)?.length ?? 0).toBe(has('hit'));
      expect(acted).not.toMatch(/picked up|destroyed|draw| won/);
      expect(arrived?.match(/picked up/g)?.length ?? 0).toBe(has('pickup'));
      expect(arrived).toBe(whole.slice(0, whole.length - has('match-end')).join(' '));
      counts.hit += has('hit');
      counts.pickup += has('pickup');
      counts.end += has('match-end');
    }
  }
  expect(Math.min(...Object.values(counts))).toBeGreaterThan(20);
});

it('keeps the same room for the account in every match', () => {
  const rooms = logs.map((log) => {
    const { turns, ...rest } = longTurn(log);
    expect(rest.initialState).toBe(log.initialState);
    return accountOf({ turns, ...rest }, 1, cast)
      .map(plainText)
      .join('\n');
  });
  expect(new Set(rooms).size).toBe(1);
  expect(rooms[0]).toContain('You tried to move, but Sentry tried to enter the same cell.');
});
