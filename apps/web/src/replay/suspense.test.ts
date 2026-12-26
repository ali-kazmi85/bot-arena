import type { EventLog } from '@bot-arena/contracts';
import { playMatch } from '@bot-arena/engine';
import { expect, it } from 'vitest';
import { generatedMatches } from '../../../../packages/engine/test/generated.ts';
import { accountOf, plainText, resultHeading } from './account.ts';
import { keyMoments } from './moments.ts';
import {
  isTold,
  momentsUntil,
  possibleAccounts,
  possibleHeadings,
  versusHeading,
} from './suspense.ts';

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
      expect(start).toBe('');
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

/** How many lines a text takes that breaks between words, if so many letters fit in one. */
function linesOf(text: string, letters: number) {
  let [lines, used] = [1, 0];
  for (const { length } of text.split(' ')) {
    if (used > 0 && used + 1 + length > letters) [lines, used] = [lines + 1, 0];
    used += (used > 0 ? 1 : 0) + length;
  }
  return lines;
}

const casts = [
  cast,
  { names: { A: 'Al', B: 'W'.repeat(20) }, you: 'B' as const },
  { names: { A: 'Same name', B: 'Same name' } },
];

it('keeps room for the heading and the account of any match, without saying how it ends', () => {
  for (const seen of casts) {
    const rooms = possibleAccounts(seen);
    const headings = possibleHeadings(seen).map(plainText);
    for (const letters of [24, 40, 46, 80]) {
      /** Lines, and the gaps between paragraphs, which are a fifth of a line. */
      const heightOf = (account: string[]) =>
        account.reduce((sum, text) => sum + linesOf(text, letters) + 0.2, 0);
      const room = rooms.reduce(
        (sum, accounts) =>
          sum + Math.max(...accounts.map((account) => heightOf(account.map(plainText)))),
        0,
      );
      const lines = Math.max(...headings.map((text) => linesOf(text, letters)));
      for (const log of logs) {
        for (const { turn } of log.turns) {
          const told = accountOf({ ...log, logVersion: 2 }, turn, seen).map(plainText);
          expect(heightOf(told), told.join(' ')).toBeLessThanOrEqual(room + 1e-9);
        }
        expect(linesOf(plainText(resultHeading(log, seen)), letters)).toBeLessThanOrEqual(lines);
      }
    }
  }
});
