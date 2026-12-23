import { facingSchema, GRID_SIZE, type Cell, type Facing } from '@bot-arena/contracts';

/** One step in each direction. */
export const STEP: Record<Facing, Cell> = {
  north: { x: 0, y: -1 },
  east: { x: 1, y: 0 },
  south: { x: 0, y: 1 },
  west: { x: -1, y: 0 },
};

/** The direction after some quarter turns clockwise. */
export function rotate(facing: Facing, quarters: number): Facing {
  const all = facingSchema.options;
  return all[(all.indexOf(facing) + quarters) % all.length] ?? facing;
}

/** Degrees clockwise from north. */
export const angleOf = (facing: Facing) => facingSchema.options.indexOf(facing) * 90;

/**
 * The cells from the one after `from` up to `to`. None if they are the same cell, and `null` if
 * `to` isn't straight ahead.
 */
export function cellsAhead(from: Cell, facing: Facing, to: Cell): Cell[] | null {
  const { x, y } = STEP[facing];
  const cells: Cell[] = [];
  for (let steps = 0; steps < GRID_SIZE; steps += 1) {
    const cell = { x: from.x + x * steps, y: from.y + y * steps };
    if (steps > 0) cells.push(cell);
    if (cell.x === to.x && cell.y === to.y) return cells;
  }
  return null;
}
