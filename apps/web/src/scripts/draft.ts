import {
  MAX_LOOP_COUNT,
  measureProgram,
  radarResultSchema,
  scanResultSchema,
} from '@bot-arena/contracts';
import type { OpenStatement } from '@bot-arena/script';
import { z } from 'zod';

/** Raise this when the shape below changes. An unknown version isn't read. */
const DRAFT_VERSION = 1;

/**
 * Far more than a script may have, and what the blocks can still show. A draft over a limit isn't
 * stored, and the player is told that the script is too big to save.
 */
export const MAX_DRAFT_NODES = 2000;
export const MAX_DRAFT_LEVELS = 100;
export const MAX_DRAFT_LENGTH = 150_000;

const conditionSchema = z.discriminatedUnion('sensor', [
  z.object({ sensor: z.literal('scan'), value: scanResultSchema }),
  z.object({ sensor: z.literal('radar'), value: radarResultSchema }),
]);

/** The contract's statements, but without IDs, and a condition can be missing. */
const statementSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal(['move', 'shoot']) }),
  z.object({ type: z.literal('turn'), direction: z.enum(['left', 'right']) }),
  z.object({
    type: z.literal('loop'),
    count: z.int().min(1).max(MAX_LOOP_COUNT).nullable(),
    get body(): z.ZodType<OpenStatement[]> {
      return z.array(statementSchema);
    },
  }),
  z.object({
    type: z.literal('if'),
    get branches() {
      const body: z.ZodType<OpenStatement[]> = z.array(statementSchema);
      return z.array(z.object({ condition: conditionSchema.nullable(), body })).min(1);
    },
    get else(): z.ZodType<OpenStatement[] | null> {
      return z.array(statementSchema).nullable();
    },
  }),
]);

const place = { x: z.int(), y: z.int() };
const pieceSchema = z.union([
  /** Blocks joined in a stack. */
  z.object({ ...place, body: z.array(statementSchema) }),
  /** A condition that isn't in an `if`. */
  z.object({ ...place, condition: conditionSchema }),
]);
/** One group of joined blocks, and where it is in the workspace. */
export type Piece = z.infer<typeof pieceSchema>;

const draftSchema = z.object({ version: z.literal(DRAFT_VERSION), pieces: z.array(pieceSchema) });

/** All the blocks of a workspace that isn't a finished script yet, in the words of the AST. */
export type Draft = z.infer<typeof draftSchema>;

/** Leaves out the statements' IDs, and gives the same blocks the same JSON every time. */
export const makeDraft = (pieces: Piece[]): Draft =>
  draftSchema.parse({ version: DRAFT_VERSION, pieces });

/** Reads a stored draft, which can be anything. `null` if it's not one. It never throws. */
export function readDraft(value: unknown): Draft | null {
  try {
    // Checked before anything walks it, since a damaged one can be nested without end.
    if (JSON.stringify(value).length > MAX_DRAFT_LENGTH) return null;
    const pieces: unknown = z.object({ pieces: z.array(z.unknown()) }).parse(value).pieces;
    const sizes = (pieces as unknown[]).map(measureProgram);
    if (sizes.some(({ levels }) => levels > MAX_DRAFT_LEVELS)) return null;
    if (sizes.reduce((total, { nodes }) => total + nodes, 0) > MAX_DRAFT_NODES) return null;
    return draftSchema.safeParse(value).data ?? null;
  } catch {
    return null;
  }
}
