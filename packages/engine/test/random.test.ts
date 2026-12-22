import { describe, expect, it } from 'vitest';
import { below, pcg32 } from '../src/random.ts';
import { times } from './helpers.ts';
import { rounds } from './pcg32-vectors.ts';

describe('the published PCG32 test vectors', () => {
  const random = pcg32(42n, 54n);
  const suits = ['h', 'c', 'd', 's'];
  const deck = 'A 2 3 4 5 6 7 8 9 T J Q K'
    .split(' ')
    .flatMap((rank) => suits.map((suit) => rank + suit));

  /** Shuffles as the vectors' author does, from the last card to the second. */
  const shuffle = () => {
    const cards = [...deck];
    for (let left = cards.length; left > 1; left -= 1) {
      const [card = ''] = cards.splice(below(random, left), 1, cards[left - 1] ?? '');
      cards[left - 1] = card;
    }
    return cards.join(' ');
  };

  const played = rounds.map(() => ({
    raw: times(6, random),
    coins: times(65, () => (below(random, 2) ? 'H' : 'T')).join(''),
    rolls: times(33, () => below(random, 6) + 1).join(' '),
    cards: shuffle(),
  }));

  it.each(rounds.map((round, index) => [index + 1, round] as const))(
    'matches round %i',
    (number, { cards, ...round }) => {
      expect(played[number - 1]).toEqual({ ...round, cards: cards.join(' ') });
    },
  );
});

describe('below', () => {
  /** A random source that returns these numbers in order. */
  const returning = (...values: number[]) => {
    const left = values.values();
    return () => {
      const { value } = left.next();
      if (value === undefined) throw new Error('Drew more numbers than expected.');
      return value;
    };
  };

  // 2^32 is 4 more than a multiple of 6, so exactly the numbers 0 to 3 are drawn again.
  it.each([
    [[4], 6, 4],
    [[3, 4], 6, 4],
    [[0, 1, 2, 3, 11], 6, 5],
    [[2 ** 32 - 1], 6, 3],
    [[0], 1, 0],
    [[0], 4, 0],
    [[2 ** 32 - 1], 2 ** 32, 2 ** 32 - 1],
  ])('turns the draws %j into a number below %i', (draws, bound, expected) => {
    expect(below(returning(...draws), bound)).toBe(expected);
  });

  it('gives up after 100 unusable draws', () => {
    expect(below(returning(...times(99, () => 0), 10), 6)).toBe(4);
    expect(() => below(returning(...times(100, () => 0), 10), 6)).toThrow(
      'No usable random number in 100 draws.',
    );
  });

  it.each([0, -1, 1.5, NaN, Infinity, 2 ** 32 + 1])('refuses to choose between %d', (bound) => {
    expect(() => below(returning(7), bound)).toThrow(RangeError);
  });
});
