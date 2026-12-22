import { z } from 'zod';
import { nodeIdSchema, radarResultSchema, scanResultSchema } from './ast.ts';
import { botIdSchema, cellSchema } from './grid.ts';
import { MAX_TURNS, turnNumberSchema } from './log.ts';

export const MAX_INSTRUCTIONS = 100;

/**
 * One instruction: the node that ran and, for a condition, what its sensor returned. A scan also
 * has the cell where it stopped: the enemy's, the nearest pickup's, or the last one it could see.
 * With a wall directly ahead, that is the bot's own cell.
 */
export const traceStepSchema = z.union([
  z.strictObject({ node: nodeIdSchema }),
  z.strictObject({
    node: nodeIdSchema,
    sensor: z.literal('scan'),
    result: scanResultSchema,
    ...cellSchema.shape,
  }),
  z.strictObject({ node: nodeIdSchema, sensor: z.literal('radar'), result: radarResultSchema }),
]);
export type TraceStep = z.infer<typeof traceStepSchema>;

/**
 * What one bot's script did, turn by turn. Private to the bot's owner. It has an entry for every
 * turn of the match, and a turn has no steps once the script has ended.
 */
export const traceSchema = z.strictObject({
  traceVersion: z.literal(1),
  bot: botIdSchema,
  turns: z
    .array(
      z.strictObject({
        turn: turnNumberSchema,
        steps: z.array(traceStepSchema).max(MAX_INSTRUCTIONS),
      }),
    )
    .min(1)
    .max(MAX_TURNS)
    .superRefine((turns, context) => {
      for (const [index, { turn }] of turns.entries()) {
        if (turn === index + 1) continue;
        const message = `Turns must be numbered from 1: expected ${index + 1}, not ${turn}.`;
        context.addIssue({ code: 'custom', path: [index, 'turn'], message });
      }
    }),
});
export type Trace = z.infer<typeof traceSchema>;
