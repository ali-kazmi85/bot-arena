import { expect, it } from 'vitest';
import { arena1, mapSchema } from '../src/index.ts';

const key = (x: number, y: number) => `${x},${y}`;
const walls = new Set(arena1.walls.map(({ x, y }) => key(x, y)));

it('has the walls listed in docs/architecture.md', () => {
  expect(arena1.walls.map(({ x, y }) => [x, y])).toEqual([
    ...[
      [6, 1],
      [8, 2],
      [9, 2],
      [6, 3],
      [4, 4],
      [1, 5],
      [4, 5],
    ],
    ...[
      [7, 6],
      [10, 6],
      [7, 7],
      [5, 8],
      [2, 9],
      [3, 9],
      [5, 10],
    ],
  ]);
});

it('is symmetric under a 180° rotation', () => {
  expect(new Set(arena1.walls.map(({ x, y }) => key(11 - x, 11 - y)))).toEqual(walls);
});

it('lets a bot reach every open cell', () => {
  const reached = new Set<string>();
  const pending: [number, number][] = [[0, 0]];
  for (let cell = pending.pop(); cell; cell = pending.pop()) {
    const [x, y] = cell;
    const outside = Math.min(x, y) < 0 || Math.max(x, y) >= arena1.size;
    if (outside || walls.has(key(x, y)) || reached.has(key(x, y))) continue;
    reached.add(key(x, y));
    pending.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  expect(reached.size).toBe(12 * 12 - 14);
});

it('rejects a repeated wall', () => {
  const [wall] = arena1.walls;
  expect(mapSchema.safeParse({ ...arena1, walls: [...arena1.walls, wall] }).success).toBe(false);
});
