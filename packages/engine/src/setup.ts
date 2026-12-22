import { facingSchema, MAX_HEALTH, seedSchema } from '@bot-arena/contracts';
import type { ArenaMap, Cell, Facing, MatchState } from '@bot-arena/contracts';
import { isWall, sameCell } from './grid.ts';
import { below, pcg32 } from './random.ts';

// The steps from a seed to a setup are documented in docs/architecture.md, under "Match setup".
// Stored matches depend on every one of them, including the order of the draws.

const STREAM = 54n;

const opposite: Record<Facing, Facing> = {
  north: 'south',
  east: 'west',
  south: 'north',
  west: 'east',
};

/** Where a cell ends up when the map is rotated by 180°. */
const rotated = ({ size }: ArenaMap, { x, y }: Cell): Cell => ({
  x: size - 1 - x,
  y: size - 1 - y,
});

/** The cells that are open and whose rotation is too, row by row from the north-west corner. */
function openCells(map: ArenaMap): Cell[] {
  const cells: Cell[] = [];
  for (let y = 0; y < map.size; y += 1) {
    for (let x = 0; x < map.size; x += 1) {
      const cell = { x, y };
      if (!isWall(map, cell) && !isWall(map, rotated(map, cell))) cells.push(cell);
    }
  }
  return cells;
}

/**
 * The state a match starts from. The same map and seed always give the same one.
 *
 * Neither bot can start in the other's line of fire: the grid has an even number of rows and
 * columns, so a cell is never in the same row or column as its rotation.
 */
export function setUpMatch(map: ArenaMap, seed: string): MatchState {
  if (!seedSchema.safeParse(seed).success) {
    throw new Error('A match seed must be six lowercase hexadecimal digits, like 8f3a2c.');
  }
  const random = pcg32(BigInt(`0x${seed}`), STREAM);
  const pick = <T>(options: readonly T[]) => options[below(random, options.length)] as T;

  let open = openCells(map);
  /** Picks an open cell and its rotation, and takes both out of `open`. */
  const pickPair = (): [Cell, Cell] => {
    const cell = pick(open);
    const partner = rotated(map, cell);
    open = open.filter((other) => !sameCell(other, cell) && !sameCell(other, partner));
    return [cell, partner];
  };

  const [a, b] = pickPair();
  const facing = pick(facingSchema.options);
  return {
    bots: [
      { id: 'A', ...a, facing, health: MAX_HEALTH },
      { id: 'B', ...b, facing: opposite[facing], health: MAX_HEALTH },
    ],
    pickups: [...pickPair(), ...pickPair()],
  };
}
