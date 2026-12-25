import { z } from 'zod';
import { programSchema } from '../ast.ts';
import { botIdSchema } from '../grid.ts';
import { endReasonSchema, eventLogSchema, isWonByEnergy, turnNumberSchema } from '../log.ts';
import { traceSchema } from '../trace.ts';
import {
  botNameSchema,
  idSchema,
  outcomeSchema,
  timestampSchema,
  versionNumberSchema,
} from './fields.ts';
import { builtInNameSchema, playerSchema } from './players.ts';

export const MAX_MATCHES_LISTED = 20;

export const matchesQuerySchema = z.strictObject({
  player: idSchema,
  /** Lists only matches older than this one. Without it, the list starts at the newest. */
  before: idSchema.optional(),
});

/** One of a player's ranked matches, from that player's side. */
export const matchSummarySchema = z
  .strictObject({
    id: idSchema,
    playedAt: timestampSchema,
    /** Which bot in the match was the player's. */
    bot: botIdSchema,
    opponent: playerSchema,
    outcome: outcomeSchema,
    reason: endReasonSchema,
    turns: turnNumberSchema,
  })
  .refine(({ outcome, reason }) => !(isWonByEnergy(reason) && outcome === 'draw'), {
    path: ['reason'],
    error: 'Energy can’t have decided a draw.',
  });
export type MatchSummary = z.infer<typeof matchSummarySchema>;

/** Newest first. It's empty for a player without ranked matches, and for an unknown one. */
export const matchListSchema = z.strictObject({
  matches: z.array(matchSummarySchema).max(MAX_MATCHES_LISTED),
  /** Whether there are older ones. To get them, send the last match's ID as `before`. */
  more: z.boolean(),
});
export type MatchList = z.infer<typeof matchListSchema>;

/** A ranked match that anyone can watch. */
export const matchSchema = z.strictObject({
  id: idSchema,
  playedAt: timestampSchema,
  players: z.strictObject({ A: playerSchema, B: playerSchema }),
  log: eventLogSchema,
});
export type Match = z.infer<typeof matchSchema>;

export const traceQuerySchema = z.strictObject({ bot: botIdSchema });

/** The script that ran in the match and what it did. The trace says which bot it was. */
const run = { script: programSchema, trace: traceSchema };

/** The signed-in player's own bot. Never sent to anyone else. */
export const ownBotTraceSchema = z.strictObject({
  builtIn: z.literal(false),
  versionId: idSchema,
  versionNumber: versionNumberSchema,
  botName: botNameSchema,
  ...run,
});

/** A built-in bot, whose scripts are public (ADR-009). The only trace a visitor can get. */
export const builtInTraceSchema = z.strictObject({
  builtIn: z.literal(true),
  name: builtInNameSchema,
  ...run,
});

export const matchTraceSchema = z.discriminatedUnion('builtIn', [
  ownBotTraceSchema,
  builtInTraceSchema,
]);
export type MatchTrace = z.infer<typeof matchTraceSchema>;
