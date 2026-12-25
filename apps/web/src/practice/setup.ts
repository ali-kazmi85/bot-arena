import { seedSchema, type EventLog } from '@bot-arena/contracts';
import { z } from 'zod';
import type { Cast } from '../replay/cast.ts';
import { opponentSchema } from './opponents.ts';

const setupSchema = z.object({
  seed: seedSchema,
  opponent: opponentSchema,
  /** For a seed that was only in the field during a test, so no match has that start. */
  unplayed: z.literal(true).optional(),
});
/** What the player chooses for a practice match. */
export type PracticeSetup = z.infer<typeof setupSchema>;

/** Reads the `practice` that a link to the workshop keeps in its history entry, if it's there. */
export function readPracticeState(state: unknown): PracticeSetup | null {
  const setup = typeof state === 'object' && state && 'practice' in state ? state.practice : null;
  return setupSchema.safeParse(setup).data ?? null;
}

/** How to play a match again from the workshop, if that's possible there: the player is always A. */
export function setupOf({ seed }: EventLog, { you, builtIn, rival }: Cast): PracticeSetup | null {
  const opponent = builtIn?.B ?? rival?.B?.id;
  return you === 'A' && opponent ? { seed, opponent } : null;
}
