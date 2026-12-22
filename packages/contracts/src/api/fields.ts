import { z } from 'zod';

// The pieces every API schema is built from. A public response may hold only strings that are
// enums or match a short pattern, so that it has no room for a script, an email address or a
// Google ID.

/**
 * A random (version 4) UUID, in lowercase. IDs are made by the server and carry no information:
 * a player's ID is never their Google ID.
 */
export const idSchema = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);

/** A UTC time, as `Date.prototype.toISOString` writes it. */
export const timestampSchema = z.iso.datetime({ precision: 3 });

/** A rating as players see it. The server keeps the fraction and rounds only what it sends. */
export const ratingSchema = z.int();

/** A place on the leaderboard. No two players share one. */
export const rankSchema = z.int().min(1);

/** 1 for a player's first submission, then one more for each. */
export const versionNumberSchema = z.int().min(1);

/**
 * What the player calls their script, as in "Submit Hunter to ranked play". It's free text, so
 * no public response has it: 1 to 40 characters, at least one of them visible, on one line.
 */
export const botNameSchema = z
  .string()
  .regex(/^(?=.*[\p{L}\p{N}\p{P}\p{S}])[^\p{Cc}\p{Cs}\p{Zl}\p{Zp}]{1,40}$/u);

/** How a match went for one of its players. */
export const outcomeSchema = z.enum(['win', 'draw', 'loss']);
export type Outcome = z.infer<typeof outcomeSchema>;
