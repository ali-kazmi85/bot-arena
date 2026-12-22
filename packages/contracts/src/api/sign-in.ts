import { z } from 'zod';

/**
 * A page of this site to come back to after signing in, such as `/workshop/submit?from=text`.
 * These characters can't form an address on another site: no scheme, `//`, `\`, `.` or `%`.
 */
export const returnPathSchema = z
  .string()
  .max(200)
  .regex(/^\/(?:[\w-]+(?:\/[\w-]+)*\/?)?(?:\?[\w=&-]*)?$/);

export const signInQuerySchema = z.strictObject({
  /** The home page without it. */
  returnTo: returnPathSchema.optional(),
});

/**
 * What Google adds to the callback address. It can add more than this, so this is the one schema
 * that ignores unknown fields instead of refusing them.
 */
export const signInCallbackQuerySchema = z.object({
  state: z.string().max(2048).optional(),
  code: z.string().max(2048).optional(),
  error: z.string().max(2048).optional(),
});

/** Set on the page the player comes back to when signing in didn't work, as in `?signInError=failed`. */
export const SIGN_IN_ERROR_PARAM = 'signInError';
/** `cancelled` is the player's choice at Google. `failed` is everything else. */
export const signInErrorSchema = z.enum(['cancelled', 'failed']);
export type SignInError = z.infer<typeof signInErrorSchema>;
