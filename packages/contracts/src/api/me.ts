import { z } from 'zod';
import { idSchema } from './fields.ts';
import { displayNameSchema } from './players.ts';
import { activeVersionSchema } from './versions.ts';

/** The signed-in player, as only they see it. */
export const meSchema = z.strictObject({
  id: idSchema,
  /** `null` until the player chooses one, which they must do before they submit. */
  name: displayNameSchema.nullable(),
  /** `null` until the first submission. */
  activeVersion: activeVersionSchema.nullable(),
});
export type Me = z.infer<typeof meSchema>;

export const setNameRequestSchema = z.strictObject({ name: displayNameSchema });
export type SetNameRequest = z.infer<typeof setNameRequestSchema>;
