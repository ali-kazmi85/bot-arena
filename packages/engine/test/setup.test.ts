import { arena1, initialStateSchema } from '@bot-arena/contracts';
import type { ArenaMap, Cell, Facing, MatchState } from '@bot-arena/contracts';
import { beforeAll, describe, expect, it } from 'vitest';
import { setUpMatch } from '../src/setup.ts';
import { freeze, mapWith, randomFrom, times } from './helpers.ts';

// The rules are checked here without the engine's own grid helpers.

const key = ({ x, y }: Cell) => `${x},${y}`;
const turned = ({ x, y }: Cell): Cell => ({ x: 11 - x, y: 11 - y });
const allCells = times(144, (index) => ({ x: index % 12, y: (index - (index % 12)) / 12 }));
const behind: Record<Facing, Facing> = {
  north: 'south',
  south: 'north',
  east: 'west',
  west: 'east',
};

/** Whether a shot fired by `bot` would reach `target`. */
function hits(bot: Cell & { facing: Facing }, target: Cell, walls: Set<string>): boolean {
  let { x, y } = bot;
  for (let distance = 1; distance <= 5; distance += 1) {
    if (bot.facing === 'north') y -= 1;
    if (bot.facing === 'south') y += 1;
    if (bot.facing === 'west') x -= 1;
    if (bot.facing === 'east') x += 1;
    if (walls.has(key({ x, y }))) return false;
    if (x === target.x && y === target.y) return true;
  }
  return false;
}

/** The setup rules a state breaks. Collected by name, because 10,000 `expect`s would be slow. */
function brokenRules({ bots: [a, b], pickups }: MatchState, map: ArenaMap): string[] {
  const walls = new Set(map.walls.map(key));
  const cells = [a, b, ...pickups].map(key);
  const [first, firstPartner, second, secondPartner] = pickups;
  const isPair = (one?: Cell, other?: Cell) => one && other && key(turned(one)) === key(other);
  const rules = {
    'B is A rotated': isPair(a, b) && b.facing === behind[a.facing],
    'A does not start in the line of fire': !hits(b, a, walls),
    'B does not start in the line of fire': !hits(a, b, walls),
    'nothing overlaps': new Set(cells).size === cells.length,
    'nothing is on a wall': cells.every((cell) => !walls.has(cell)),
    'there are 4 pickups': pickups.length === 4,
    'pickups are rotated pairs': isPair(first, firstPartner) && isPair(second, secondPartner),
    'both bots have 3 health': a.health === 3 && b.health === 3,
  };
  return Object.entries(rules).flatMap(([rule, holds]) => (holds ? [] : [rule]));
}

const toSeed = (value: number) => value.toString(16).padStart(6, '0');

describe('10,000 seeds', () => {
  // Evenly spread from 000000 to ffdc43, so that every digit varies.
  const seeds = times(10_000, (index) => toSeed(index * 1677));
  let setups: { seed: string; setup: MatchState }[] = [];
  beforeAll(() => {
    setups = seeds.map((seed) => ({ seed, setup: setUpMatch(arena1, seed) }));
  });

  it('all follow the setup rules', () => {
    const broken = setups.flatMap(({ seed, setup }) =>
      brokenRules(setup, arena1).map((rule) => `${seed}: ${rule}`),
    );
    expect(new Set(seeds).size).toBe(10_000);
    expect(broken).toEqual([]);
  });

  it('use every open cell and facing about equally often', () => {
    const count = (values: string[]) => {
      const counts = new Map<string, number>();
      for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
      return counts;
    };
    const walls = new Set(arena1.walls.map(key));
    const open = allCells.map(key).filter((cell) => !walls.has(cell));
    const starts = count(setups.map(({ setup }) => key(setup.bots[0])));
    const pickups = count(setups.flatMap(({ setup }) => setup.pickups.map(key)));
    const facings = count(setups.map(({ setup }) => setup.bots[0].facing));

    expect([...starts.keys()].sort()).toEqual([...open].sort());
    expect([...pickups.keys()].sort()).toEqual([...open].sort());
    expect([...facings.keys()].sort()).toEqual(['east', 'north', 'south', 'west']);
    // About five standard deviations either side of the averages: 77, 308 and 2,500.
    const outside = (counts: Map<string, number>, low: number, high: number) =>
      [...counts].filter(([, times]) => times < low || times > high);
    expect(outside(starts, 33, 121)).toEqual([]);
    expect(outside(pickups, 185, 431)).toEqual([]);
    expect(outside(facings, 2283, 2717)).toEqual([]);
  });
});

describe('pinned setups', () => {
  // If one of these fails, the same seeds no longer give the same matches. Once matches are
  // stored, that needs a new engine version (ADR-004), not a new expected value.
  const pinned: [string, [number, number, Facing], [number, number][]][] = [
    // Worked out by hand from the first four published PCG32 numbers in pcg32-vectors.ts.
    [
      '00002a',
      [10, 4, 'east'],
      [
        [5, 4],
        [6, 7],
        [7, 0],
        [4, 11],
      ],
    ],
    // These came from the engine. Each was checked against the map and the rules by hand.
    [
      '000000',
      [6, 9, 'west'],
      [
        [10, 2],
        [1, 9],
        [3, 7],
        [8, 4],
      ],
    ],
    [
      'ffffff',
      [6, 6, 'west'],
      [
        [2, 0],
        [9, 11],
        [1, 11],
        [10, 0],
      ],
    ],
    [
      '8f3a2c',
      [1, 6, 'south'],
      [
        [0, 3],
        [11, 8],
        [8, 7],
        [3, 4],
      ],
    ],
    [
      '123456',
      [11, 9, 'west'],
      [
        [7, 10],
        [4, 1],
        [2, 6],
        [9, 5],
      ],
    ],
  ];

  it.each(pinned)('%s', (seed, [x, y, facing], pickups) => {
    const setup = setUpMatch(arena1, seed);
    const partner = turned({ x, y });
    expect(setup).toEqual({
      bots: [
        { id: 'A', x, y, facing, health: 3 },
        { id: 'B', ...partner, facing: behind[facing], health: 3 },
      ],
      pickups: pickups.map(([px, py]) => ({ x: px, y: py })),
    });
    expect(brokenRules(setup, arena1)).toEqual([]);
    expect(initialStateSchema.safeParse(setup).success).toBe(true);
  });
});

describe('the same seed', () => {
  it('gives the same setup every time, whatever ran in between', () => {
    const map = freeze(mapWith(arena1.walls.map((wall) => ({ ...wall }))));
    const seeds = times(200, (index) => toSeed(index * 83_000));
    const first = seeds.map((seed) => setUpMatch(map, seed));
    const again = seeds.toReversed().map((seed) => setUpMatch(map, seed));
    expect(again.toReversed()).toEqual(first);
  });

  it('gives a new object, so changing one match leaves the next alone', () => {
    const setup = setUpMatch(arena1, '8f3a2c');
    const before = JSON.stringify(setup);
    setup.bots[0].x = -1;
    setup.pickups.length = 0;
    expect(JSON.stringify(setUpMatch(arena1, '8f3a2c'))).toBe(before);
  });
});

describe('a malformed seed', () => {
  it.each([
    ['empty', ''],
    ['blank', '      '],
    ['too short', '8f3a2'],
    ['too long', '8f3a2c0'],
    ['very long', 'a'.repeat(100_000)],
    ['uppercase', '8F3A2C'],
    ['not hexadecimal', '8f3a2g'],
    ['prefixed', '0x8f3a'],
    ['negative', '-8f3a2'],
    ['with a separator', '8f_a2c'],
    ['with a space before', ' 8f3a2c'],
    ['with a newline after', '8f3a2c\n'],
    ['two lines', '8f3a2c\n8f3a2c'],
    ['full-width digits', '８f3a2c'],
    ['an emoji', '\u{1f916}8f3a'],
    ['a number', 123456],
    ['a list', ['8f3a2c']],
    ['an object', { toString: () => '8f3a2c' }],
    ['null', null],
    ['missing', undefined],
  ])('is refused when it is %s', (_, seed) => {
    expect(() => setUpMatch(arena1, seed as string)).toThrow(
      'A match seed must be six lowercase hexadecimal digits, like 8f3a2c.',
    );
  });

  it.each(['000000', 'ffffff', '000001', '123456', 'abcdef'])('does not include %s', (seed) => {
    expect(brokenRules(setUpMatch(arena1, seed), arena1)).toEqual([]);
  });
});

describe('other maps', () => {
  /** A map where only these cells are open. */
  const onlyOpen = (...open: Cell[]) =>
    mapWith(allCells.filter((cell) => !open.some((other) => key(other) === key(cell))));
  const corners = [
    { x: 0, y: 0 },
    { x: 11, y: 11 },
    { x: 0, y: 11 },
    { x: 11, y: 0 },
  ];

  it('follow the rules too, even if a map is not symmetric', () => {
    const next = randomFrom(8);
    const broken = times(500, (index) => {
      const chance = index % 6;
      const map = mapWith(allCells.filter(() => next(10) < chance));
      return brokenRules(setUpMatch(map, toSeed(next(0x1000000))), map);
    });
    expect(broken.flat()).toEqual([]);
  });

  it('work with exactly enough open cells, and are refused with fewer', () => {
    const map = onlyOpen(...corners, { x: 3, y: 5 }, { x: 8, y: 6 });
    expect(brokenRules(setUpMatch(map, '8f3a2c'), map)).toEqual([]);
    expect(() => setUpMatch(onlyOpen(...corners), '8f3a2c')).toThrow(RangeError);
  });
});
