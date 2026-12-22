import { z } from 'zod';
import { idSchema } from './fields.ts';

/** The house players. Nobody can take their names, in any mix of upper and lower case. */
export const builtInNameSchema = z.enum(['Charger', 'Sentry', 'Hunter']);
export type BuiltInName = z.infer<typeof builtInNameSchema>;

/**
 * What the player typed, never something from their Google account. Unique without regard to case.
 * The letters are A to Z only, so that no letter can pass for one from another alphabet. A name
 * needs at least one, because a Google ID is a long number.
 */
export const displayNameSchema = z.string().regex(/^(?=[0-9_-]*[A-Za-z])[A-Za-z0-9_-]{3,20}$/);

/** A player as everyone sees them. */
export const playerSchema = z.strictObject({
  id: idSchema,
  name: displayNameSchema,
  builtIn: z.boolean(),
});
export type Player = z.infer<typeof playerSchema>;
