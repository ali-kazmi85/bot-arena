import { z } from 'zod';
import { idSchema, rankSchema, ratingSchema } from './fields.ts';
import { playerSchema } from './players.ts';

export const DEFAULT_PAGE_SIZE = 10;
export const MAX_PAGE_SIZE = 50;
export const MAX_PAGE = 99_999;

/** A whole number from 1 to `max`, as a query writes it. `Number` alone would accept "" and "1e3". */
const queryNumber = (max: number) =>
  z
    .string()
    .regex(/^[1-9]\d{0,4}$/)
    .transform(Number)
    .pipe(z.int().max(max));

export const leaderboardQuerySchema = z.strictObject({
  /** The first page without it. */
  page: queryNumber(MAX_PAGE).optional(),
  /** `DEFAULT_PAGE_SIZE` without it. */
  pageSize: queryNumber(MAX_PAGE_SIZE).optional(),
});

export const leaderboardEntrySchema = z
  .strictObject({
    rank: rankSchema,
    player: playerSchema,
    rating: ratingSchema,
    seriesPlayed: z.int().min(0),
    /** Matches won out of matches played, as a whole percentage. `null` before the first series. */
    winRate: z.int().min(0).max(100).nullable(),
    /** The match "Watch latest" opens. `null` before the first series. */
    latestMatchId: idSchema.nullable(),
  })
  .superRefine(({ seriesPlayed, winRate, latestMatchId }, context) => {
    const hasPlayed = seriesPlayed > 0;
    if ((winRate !== null) === hasPlayed && (latestMatchId !== null) === hasPlayed) return;
    const message = 'A player has a win rate and a latest match once they have played a series.';
    context.addIssue({ code: 'custom', path: ['seriesPlayed'], message });
  });
export type LeaderboardEntry = z.infer<typeof leaderboardEntrySchema>;

/** Everyone who has submitted a version, and the built-in bots. A page past the end is empty. */
export const leaderboardSchema = z
  .strictObject({
    page: z.int().min(1).max(MAX_PAGE),
    pageSize: z.int().min(1).max(MAX_PAGE_SIZE),
    /** How many players there are on all pages. */
    total: z.int().min(0),
    entries: z.array(leaderboardEntrySchema).max(MAX_PAGE_SIZE),
  })
  .superRefine(({ page, pageSize, total, entries }, context) => {
    const before = (page - 1) * pageSize;
    const expected = Math.min(pageSize, Math.max(0, total - before));
    if (entries.length !== expected) {
      const message = `This page must have ${expected} entries, not ${entries.length}.`;
      context.addIssue({ code: 'custom', path: ['entries'], message });
    }
    for (const [index, { rank }] of entries.entries()) {
      if (rank === before + index + 1) continue;
      const message = `Ranks must follow the page: expected ${before + index + 1}, not ${rank}.`;
      context.addIssue({ code: 'custom', path: ['entries', index, 'rank'], message });
      return;
    }
  });
export type Leaderboard = z.infer<typeof leaderboardSchema>;
