import { matchFixtures } from '@bot-arena/contracts/fixtures';
import { describe, expect, it } from 'vitest';
import type { Cast } from './cast.ts';
import { keyMoments, placeInRow } from './moments.ts';

const names = { A: 'Hunter', B: 'Sentry' };
const list = (match: keyof typeof matchFixtures, cast: Cast) =>
  keyMoments(matchFixtures[match].log, cast).map(({ turn, marks, words }) => {
    return `${turn} ${marks.map(({ mark, tone }) => `${mark}/${tone}`).join('+')} ${words}`;
  });

it('finds the hits, the pickups and the end, from the viewer’s side', () => {
  expect(list('move-failures', { names, you: 'A' })).toEqual([
    '4 block/opponent Sentry hit you',
    '6 block/opponent Sentry hit you',
    '7 triangle/you You hit Sentry',
    '10 triangle/you You hit Sentry',
    '11 cross/you You hit Sentry, Sentry was destroyed',
  ]);
  expect(list('move-failures', { names, you: 'B' }).at(-1)).toBe(
    '11 cross/opponent Hunter hit you, you were destroyed',
  );
  expect(list('mutual-destruction', { names }).slice(-2)).toEqual([
    '6 block/opponent+triangle/you Sentry hit Hunter, Hunter hit Sentry',
    '7 cross/neutral Sentry hit Hunter, Hunter hit Sentry, both bots were destroyed',
  ]);
  expect(list('turn-limit-win', { names }).slice(-2)).toEqual([
    '4 gem/energy Hunter took energy',
    '200 flag/opponent the turn limit ended the match',
  ]);
});

it('says of the end that energy decided it, with the winner’s color', () => {
  const end = (match: keyof typeof matchFixtures, cast: Cast) => list(match, cast).at(-1);
  expect(end('energy-mutual-destruction', { names, you: 'A' })).toBe(
    '7 cross/you Sentry hit you, You hit Sentry, both bots were destroyed, you won with more energy',
  );
  expect(end('energy-mutual-destruction', { names, you: 'B' })).toBe(
    '7 cross/opponent You hit Hunter, Hunter hit you, both bots were destroyed, Hunter won with more energy',
  );
  expect(end('energy-turn-limit', { names })).toBe(
    '200 gem/energy+flag/opponent Sentry took energy, the turn limit ended the match, Sentry won with more energy',
  );
  expect(end('energy-equal', { names })).toBe(
    '7 cross/neutral Sentry hit Hunter, Hunter hit Sentry, both bots were destroyed',
  );
});

describe('placeInRow', () => {
  it('leaves boxes that have room where they belong', () => {
    expect(placeInRow([{ center: 50, width: 20 }], 100)).toEqual([{ left: 40, width: 20 }]);
  });

  it('keeps crowded boxes in order, apart and in the row', () => {
    for (let count = 1; count <= 60; count += 1) {
      for (const at of [0, 40, 299, 300]) {
        const boxes = Array.from({ length: count }, (_, index) => ({
          center: Math.min(at + index, 300),
          width: 24 + (index % 3) * 20,
        }));
        const placed = placeInRow(boxes, 300);
        let end = 0;
        for (const { left, width } of placed) {
          expect(left).toBeGreaterThanOrEqual(end - 1e-6);
          expect(width).toBeGreaterThan(0);
          end = left + width;
        }
        expect(end).toBeLessThanOrEqual(300 + 1e-6);
      }
    }
  });
});
