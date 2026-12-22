import { z } from 'zod';
import arena1Json from '../maps/arena-1.json' with { type: 'json' };
import { cellSchema, GRID_SIZE } from './grid.ts';

/** Published maps never change. A new layout gets a new ID. */
export const mapIdSchema = z.enum(['arena-1']);

export const mapSchema = z.strictObject({
  id: mapIdSchema,
  size: z.literal(GRID_SIZE),
  walls: z
    .array(cellSchema)
    .max(GRID_SIZE * GRID_SIZE)
    .superRefine((walls, context) => {
      const seen = new Set<string>();
      for (const [index, { x, y }] of walls.entries()) {
        const key = `${x},${y}`;
        if (seen.has(key)) {
          context.addIssue({
            code: 'custom',
            path: [index],
            message: `Wall (${key}) is repeated.`,
          });
        }
        seen.add(key);
      }
    }),
});
export type ArenaMap = z.infer<typeof mapSchema>;

export const arena1: ArenaMap = mapSchema.parse(arena1Json);
