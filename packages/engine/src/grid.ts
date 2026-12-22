import type { ArenaMap, Cell, Facing } from '@bot-arena/contracts';

/** How far a shot travels and a scan sees. */
export const SHOT_RANGE = 5;

/** Where a bot is and which way it faces. */
export interface Pose extends Cell {
  facing: Facing;
}

/** One cell in each direction. `x` grows east and `y` grows south. */
export const STEPS: Record<Facing, Cell> = {
  north: { x: 0, y: -1 },
  east: { x: 1, y: 0 },
  south: { x: 0, y: 1 },
  west: { x: -1, y: 0 },
};

/** The direction a bot faces after turning left or right. */
export const TURNS: Record<'left' | 'right', Record<Facing, Facing>> = {
  left: { north: 'west', west: 'south', south: 'east', east: 'north' },
  right: { north: 'east', east: 'south', south: 'west', west: 'north' },
};

export const sameCell = (a: Cell, b: Cell) => a.x === b.x && a.y === b.y;

/** The cell `distance` cells in front of a bot. It can be outside the grid. */
export function cellAhead({ x, y, facing }: Pose, distance = 1): Cell {
  const step = STEPS[facing];
  return { x: x + step.x * distance, y: y + step.y * distance };
}

/** Whether a cell is blocked: a wall, or outside the grid. */
export function isWall({ size, walls }: ArenaMap, cell: Cell): boolean {
  const inside = cell.x >= 0 && cell.y >= 0 && cell.x < size && cell.y < size;
  return !inside || walls.some((wall) => sameCell(wall, cell));
}

/** The cells a shot fired now would cross, nearest first, if nothing but walls stopped it. */
export function lineOfFire(map: ArenaMap, bot: Pose): Cell[] {
  const cells: Cell[] = [];
  for (let distance = 1; distance <= SHOT_RANGE; distance += 1) {
    const cell = cellAhead(bot, distance);
    if (isWall(map, cell)) break;
    cells.push(cell);
  }
  return cells;
}
