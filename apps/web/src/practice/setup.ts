import { seedSchema, type EventLog } from '@bot-arena/contracts';
import { builtInBots, findBuiltInBot } from '@bot-arena/script/bots';
import { z } from 'zod';
import type { Cast } from '../replay/cast.ts';

export const opponentSchema = z.enum(builtInBots.map(({ id }) => id));

const setupSchema = z.object({ seed: seedSchema, opponent: opponentSchema });
/** What the player chooses for a practice match. */
export type PracticeSetup = z.infer<typeof setupSchema>;

/** What a player who never ran a match starts with, as in the design. */
export const FIRST_OPPONENT: PracticeSetup['opponent'] = 'sentry';

/** Reads the `practice` that a link to the workshop keeps in its history entry, if it's there. */
export function readPracticeState(state: unknown): PracticeSetup | null {
  const setup = typeof state === 'object' && state && 'practice' in state ? state.practice : null;
  return setupSchema.safeParse(setup).data ?? null;
}

/** How to play a match again from the workshop, if that's possible there: the player is always A. */
export function setupOf({ seed }: EventLog, { you, builtIn }: Cast): PracticeSetup | null {
  const opponent = findBuiltInBot(builtIn?.B)?.id;
  return you === 'A' && opponent ? { seed, opponent } : null;
}
