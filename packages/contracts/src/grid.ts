import { z } from 'zod';

export const GRID_SIZE = 12;

const coordinate = z
  .int()
  .min(0)
  .max(GRID_SIZE - 1);

/** `x` grows east and `y` grows south. */
export const cellSchema = z.strictObject({ x: coordinate, y: coordinate });
export type Cell = z.infer<typeof cellSchema>;

/** In clockwise order. */
export const facingSchema = z.enum(['north', 'east', 'south', 'west']);
export type Facing = z.infer<typeof facingSchema>;

/** `A` is the match's first bot and `B` its second. */
export const botIdSchema = z.enum(['A', 'B']);
export type BotId = z.infer<typeof botIdSchema>;
