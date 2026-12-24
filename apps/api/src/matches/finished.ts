import { and, desc, eq, isNotNull, or, sql } from 'drizzle-orm';
import type { AnyColumn } from 'drizzle-orm';
import { unionAll } from 'drizzle-orm/pg-core';
import type { Database } from '../database/client.ts';
import { series } from '../database/schema.ts';

// A match is public once its series is finished. Before that, nothing may show that it exists, so
// everything that reads matches for others goes by `finished`.

type Db = Database['db'];

export const finished = isNotNull(series.finishedAt);

/** The rows of `series` that are finished and have this player in one role. Each has an index. */
export const isPlayer = (player: string | AnyColumn) => and(finished, eq(series.playerId, player));
export const isOpponent = (player: string | AnyColumn) =>
  and(finished, eq(series.opponentId, player));
export const hasPlayer = (player: string) =>
  and(finished, or(eq(series.playerId, player), eq(series.opponentId, player)));

/**
 * A player's latest finished series in either role, newest first. Two of one player never finish in
 * the same transaction, so the ID only decides between equal milliseconds. `upTo` is the first one
 * to list. Within a series, the match with the highest position is the newest.
 */
export function latestSeries(
  db: Db,
  player: string | AnyColumn,
  limit: number,
  upTo?: { finishedAt: Date | null; id: string },
) {
  const until =
    upTo && sql`(${series.finishedAt}, ${series.id}) <= (${upTo.finishedAt}, ${upTo.id})`;
  const inRole = (role: ReturnType<typeof isPlayer>) =>
    db
      .select({ id: series.id, finishedAt: series.finishedAt })
      .from(series)
      .where(and(role, until))
      .orderBy(desc(series.finishedAt), desc(series.id))
      .limit(limit);
  return unionAll(inRole(isPlayer(player)), inRole(isOpponent(player)))
    .orderBy(desc(sql`finished_at`), desc(sql`id`))
    .limit(limit);
}
