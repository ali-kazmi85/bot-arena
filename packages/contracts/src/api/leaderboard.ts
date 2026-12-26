import { z } from 'zod';
import { idSchema, rankSchema, ratingSchema } from './fields.ts';
import { playerSchema } from './players.ts';
import { MATCHES_PER_SERIES } from './versions.ts';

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

/**
 * A page sends this header to get each entry's `record`. The page that a player opened before there
 * was one refuses any field it doesn't know, so the server sends it only to those that ask. A server
 * from before then ignores the header, and answers without it.
 */
export const RECORD_HEADER = { name: 'bot-arena-include', value: 'record' } as const;

/** How many matches ended in each way for the player. */
export const matchRecordSchema = z.strictObject({
  win: z.int().min(0),
  draw: z.int().min(0),
  loss: z.int().min(0),
});
export type MatchRecord = z.infer<typeof matchRecordSchema>;

/** Matches won out of matches played, as a whole percentage. `null` without any. */
export function winRateOf({ win, draw, loss }: MatchRecord): number | null {
  const played = win + draw + loss;
  // Rounded half up, without a fraction that could be a little off.
  return played === 0 ? null : Math.floor((200 * win + played) / (2 * played));
}

export const leaderboardEntrySchema = z
  .strictObject({
    rank: rankSchema,
    player: playerSchema,
    rating: ratingSchema,
    seriesPlayed: z.int().min(0),
    /** Matches won out of matches played, as a whole percentage. `null` before the first series. */
    winRate: z.int().min(0).max(100).nullable(),
    /** All matches of these series. Only for a page that sent `RECORD_HEADER`. */
    record: matchRecordSchema.optional(),
    /** The match "Watch latest" opens. `null` before the first series. */
    latestMatchId: idSchema.nullable(),
  })
  .superRefine(({ seriesPlayed, winRate, record, latestMatchId }, context) => {
    const hasPlayed = seriesPlayed > 0;
    if ((winRate !== null) !== hasPlayed || (latestMatchId !== null) !== hasPlayed) {
      const message = 'A player has a win rate and a latest match once they have played a series.';
      context.addIssue({ code: 'custom', path: ['seriesPlayed'], message });
      return;
    }
    if (!record) return;
    const played = record.win + record.draw + record.loss;
    const expected = seriesPlayed * MATCHES_PER_SERIES;
    if (played !== expected) {
      const message = `The series have ${expected} matches, not ${played}.`;
      context.addIssue({ code: 'custom', path: ['record'], message });
    } else if (winRate !== winRateOf(record)) {
      const message = `These matches make a win rate of ${winRateOf(record)}, not ${winRate}.`;
      context.addIssue({ code: 'custom', path: ['winRate'], message });
    }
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
