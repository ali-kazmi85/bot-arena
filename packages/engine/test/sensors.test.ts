import { arena1, facingSchema, GRID_SIZE } from '@bot-arena/contracts';
import type { ArenaMap, Cell, Facing, RadarResult, ScanResult } from '@bot-arena/contracts';
import { describe, expect, it } from 'vitest';
import { cellAhead } from '../src/grid.ts';
import { radar, scan } from '../src/sensors.ts';
import { mapWith, randomFrom, times } from './helpers.ts';

const facings = facingSchema.options;
const FAR = { x: 11, y: 11 };

/** Starting cells with 7 open cells ahead, each away from the middle so no axis is mixed up. */
const starts: Record<Facing, Cell> = {
  north: { x: 3, y: 8 },
  east: { x: 2, y: 4 },
  south: { x: 7, y: 1 },
  west: { x: 9, y: 5 },
};

/** `distance` cells ahead of the starting cell, written out without the engine's own helpers. */
function ahead(facing: Facing, distance: number): Cell {
  const { x, y } = starts[facing];
  if (facing === 'north') return { x, y: y - distance };
  if (facing === 'south') return { x, y: y + distance };
  return facing === 'east' ? { x: x + distance, y } : { x: x - distance, y };
}

interface Scene {
  enemy?: number;
  walls?: number[];
  pickups?: number[];
}

/** Each scene lists distances ahead. The answer is the result and how far away the scan stopped. */
const scenes: [string, Scene, ScanResult, number][] = [
  ['enemy at 1', { enemy: 1 }, 'enemy', 1],
  ['enemy at 2', { enemy: 2 }, 'enemy', 2],
  ['enemy at 3', { enemy: 3 }, 'enemy', 3],
  ['enemy at 4', { enemy: 4 }, 'enemy', 4],
  ['enemy at 5', { enemy: 5 }, 'enemy', 5],
  ['enemy at 6', { enemy: 6 }, 'empty', 5],
  ['enemy right behind the bot', { enemy: -1 }, 'empty', 5],

  ['pickup at 1', { pickups: [1] }, 'energy', 1],
  ['pickup at 2', { pickups: [2] }, 'energy', 2],
  ['pickup at 3', { pickups: [3] }, 'energy', 3],
  ['pickup at 4', { pickups: [4] }, 'energy', 4],
  ['pickup at 5', { pickups: [5] }, 'energy', 5],
  ['pickup at 6', { pickups: [6] }, 'empty', 5],
  ['pickup right behind the bot', { pickups: [-1] }, 'empty', 5],
  ['the nearest of several pickups', { pickups: [5, 2, 4] }, 'energy', 2],

  ['wall at 1', { walls: [1] }, 'wall', 0],
  ['wall at 2', { walls: [2] }, 'empty', 1],
  ['wall at 3', { walls: [3] }, 'empty', 2],
  ['wall at 4', { walls: [4] }, 'empty', 3],
  ['wall at 5', { walls: [5] }, 'empty', 4],
  ['wall at 6', { walls: [6] }, 'empty', 5],
  ['wall right behind the bot', { walls: [-1] }, 'empty', 5],
  ['the nearest of several walls', { walls: [5, 2, 4] }, 'empty', 1],

  ['enemy behind a wall at 1', { enemy: 2, walls: [1] }, 'wall', 0],
  ['enemy at 3 behind a wall', { enemy: 3, walls: [2] }, 'empty', 1],
  ['enemy at 5 behind a wall', { enemy: 5, walls: [4] }, 'empty', 3],
  ['enemy at 5 before a wall', { enemy: 5, walls: [6] }, 'enemy', 5],
  ['enemy at 1 before a wall', { enemy: 1, walls: [2] }, 'enemy', 1],

  ['pickup behind a wall at 1', { pickups: [2], walls: [1] }, 'wall', 0],
  ['pickup at 3 behind a wall', { pickups: [3], walls: [2] }, 'empty', 1],
  ['pickup at 5 behind a wall', { pickups: [5], walls: [4] }, 'empty', 3],
  ['pickup at 5 before a wall', { pickups: [5], walls: [6] }, 'energy', 5],
  ['pickups on both sides of a wall', { pickups: [4, 2], walls: [3] }, 'energy', 2],

  ['enemy past a pickup', { enemy: 5, pickups: [1] }, 'enemy', 5],
  ['enemy on a pickup', { enemy: 3, pickups: [3] }, 'enemy', 3],
  ['enemy before a pickup', { enemy: 2, pickups: [4] }, 'enemy', 2],
  ['enemy out of range past a pickup', { enemy: 6, pickups: [4] }, 'energy', 4],
  ['pickup, then a wall, then the enemy', { enemy: 4, pickups: [2], walls: [3] }, 'energy', 2],
];

describe.each(facings)('scan facing %s', (facing) => {
  const at = (distance: number) => ahead(facing, distance);
  const bot = { ...starts[facing], facing };

  it('has nothing in sight on an open field', () => {
    const view = { map: mapWith([]), bot, enemy: FAR, pickups: [] };
    expect(scan(view)).toEqual({ result: 'empty', ...at(5) });
  });

  it.each(scenes)('%s', (_, { enemy, walls = [], pickups = [] }, result, distance) => {
    const view = {
      map: mapWith(walls.map(at)),
      bot,
      enemy: enemy === undefined ? FAR : at(enemy),
      pickups: pickups.map(at),
    };
    expect(scan(view)).toEqual({ result, ...at(distance) });
  });

  it('ignores the enemy, walls and pickups in the next row or column', () => {
    const beside = ({ x, y }: Cell) =>
      facing === 'north' || facing === 'south' ? { x: x + 1, y } : { x, y: y + 1 };
    const row = [1, 2, 3, 4, 5].map((distance) => beside(at(distance)));
    const view = {
      map: mapWith(row.slice(1, 3)),
      bot,
      enemy: beside(at(1)),
      pickups: row.slice(3),
    };
    expect(scan(view)).toEqual({ result: 'empty', ...at(5) });
  });

  it.each([
    [0, 'wall'],
    [1, 'empty'],
    [2, 'empty'],
    [3, 'empty'],
    [4, 'empty'],
    [5, 'empty'],
    [6, 'empty'],
  ] as const)('with %i open cells before the edge is %s', (open, result) => {
    const edge = { north: { x: 4, y: open }, west: { x: open, y: 4 } };
    const far = { south: { x: 4, y: 11 - open }, east: { x: 11 - open, y: 4 } };
    const here = { ...edge, ...far }[facing];
    const reach = Math.min(open, 5);
    const last = {
      north: { x: 4, y: open - reach },
      west: { x: open - reach, y: 4 },
      south: { x: 4, y: 11 - open + reach },
      east: { x: 11 - open + reach, y: 4 },
    }[facing];
    const view = { map: mapWith([]), bot: { ...here, facing }, enemy: { x: 5, y: 5 }, pickups: [] };
    expect(scan(view)).toEqual({ result, ...last });
  });
});

/** The enemy's offset, and what `radar` returns facing north, east, south and west. */
const directions: [string, number, number, RadarResult[]][] = [
  ['north', 0, -4, ['ahead', 'left', 'behind', 'right']],
  ['north, a little east', 3, -4, ['ahead', 'left', 'behind', 'right']],
  ['north-east (tie)', 4, -4, ['ahead', 'ahead', 'behind', 'behind']],
  ['east, a little north', 4, -3, ['right', 'ahead', 'left', 'behind']],
  ['east', 4, 0, ['right', 'ahead', 'left', 'behind']],
  ['east, a little south', 4, 3, ['right', 'ahead', 'left', 'behind']],
  ['south-east (tie)', 4, 4, ['behind', 'ahead', 'ahead', 'behind']],
  ['south, a little east', 3, 4, ['behind', 'right', 'ahead', 'left']],
  ['south', 0, 4, ['behind', 'right', 'ahead', 'left']],
  ['south, a little west', -3, 4, ['behind', 'right', 'ahead', 'left']],
  ['south-west (tie)', -4, 4, ['behind', 'behind', 'ahead', 'ahead']],
  ['west, a little south', -4, 3, ['left', 'behind', 'right', 'ahead']],
  ['west', -4, 0, ['left', 'behind', 'right', 'ahead']],
  ['west, a little north', -4, -3, ['left', 'behind', 'right', 'ahead']],
  ['north-west (tie)', -4, -4, ['ahead', 'behind', 'behind', 'ahead']],
  ['north, a little west', -3, -4, ['ahead', 'left', 'behind', 'right']],
  ['right next to it, north', 0, -1, ['ahead', 'left', 'behind', 'right']],
  ['right next to it, west', -1, 0, ['left', 'behind', 'right', 'ahead']],
];

describe('radar with the enemy to the', () => {
  it.each(directions)('%s', (_, x, y, expected) => {
    const bot = { x: 5, y: 5 };
    const enemy = { x: 5 + x, y: 5 + y };
    const everyOtherCell = times(GRID_SIZE ** 2, (index) => ({
      x: index % GRID_SIZE,
      y: (index - (index % GRID_SIZE)) / GRID_SIZE,
    })).filter((cell) => ![bot, enemy].some((used) => used.x === cell.x && used.y === cell.y));
    for (const walls of [[], everyOtherCell]) {
      const map = mapWith(walls);
      const results = facings.map((facing) =>
        radar({ map, bot: { ...bot, facing }, enemy, pickups: [] }),
      );
      expect(results).toEqual(expected);
    }
  });

  it('works from one corner of the grid to the other', () => {
    const view = { map: arena1, enemy: { x: 11, y: 11 }, pickups: [] };
    const results = facings.map((facing) => radar({ ...view, bot: { x: 0, y: 0, facing } }));
    expect(results).toEqual(['behind', 'ahead', 'ahead', 'behind']);
  });
});

/** The definition of `scan`, from distances along the bot's facing instead of a walk. */
function scanByDistance(
  map: ArenaMap,
  bot: Cell & { facing: Facing },
  enemy: Cell,
  pickups: Cell[],
) {
  const distance = ({ x, y }: Cell) => {
    const vertical = bot.facing === 'north' || bot.facing === 'south';
    if (vertical ? x !== bot.x : y !== bot.y) return 99;
    const along = vertical ? y - bot.y : x - bot.x;
    const signed = bot.facing === 'north' || bot.facing === 'west' ? -along : along;
    return signed > 0 ? signed : 99;
  };
  const edge = { north: bot.y + 1, west: bot.x + 1, south: 12 - bot.y, east: 12 - bot.x };
  const wall = Math.min(edge[bot.facing], ...map.walls.map(distance));
  const seen = (cell: number) => cell <= 5 && cell < wall;
  const nearest = Math.min(99, ...pickups.map(distance));
  if (seen(distance(enemy))) return ['enemy', distance(enemy)] as const;
  if (wall === 1) return ['wall', 0] as const;
  if (seen(nearest)) return ['energy', nearest] as const;
  return ['empty', Math.min(5, wall - 1)] as const;
}

it('scan agrees with its definition for every pair of open cells on arena-1', () => {
  const random = randomFrom(9);
  const isOpen = ({ x, y }: Cell) => !arena1.walls.some((wall) => wall.x === x && wall.y === y);
  const open = times(144, (index) => ({ x: index % 12, y: Math.floor(index / 12) })).filter(isOpen);
  const wrong: unknown[] = [];
  const counts: Record<ScanResult, number> = { enemy: 0, wall: 0, energy: 0, empty: 0 };
  for (const cell of open) {
    for (const facing of facings) {
      for (const enemy of open) {
        if (enemy === cell) continue;
        const pickups = times(random(5), () => open[random(open.length)] ?? cell).filter(
          (pickup) => pickup !== cell,
        );
        const bot = { ...cell, facing };
        const [result, distance] = scanByDistance(arena1, bot, enemy, pickups);
        const actual = scan({ map: arena1, bot, enemy, pickups });
        const stop = distance === 0 ? cell : cellAhead(bot, distance);
        counts[result] += 1;
        if (actual.result !== result || actual.x !== stop.x || actual.y !== stop.y) {
          wrong.push({ bot, enemy, pickups, actual, result, stop });
        }
      }
    }
  }
  expect(wrong).toEqual([]);
  expect(Math.min(...Object.values(counts))).toBeGreaterThan(500);
});
