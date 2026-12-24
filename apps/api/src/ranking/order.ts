import { aliasedTable, and, count, eq, sql } from 'drizzle-orm';
import type { AnyColumn, SQL } from 'drizzle-orm';
import type { Database } from '../database/client.ts';
import { players, versions } from '../database/schema.ts';

// Who is on the leaderboard and in which order, for the leaderboard and for the rank that a run ends
// with. Both use these two, so they can't disagree.

/** Everyone who has submitted a version, however its ranking went, and the built-in bots. */
export const isOnLadder = sql`exists (select from ${versions} where ${versions.playerId} = ${players.id})`;

/**
 * What the order goes by: the exact rating, the highest first, and between equals whoever joined
 * first, and then the ID. So no two players share a place.
 */
export const placeOf = (player: Record<'rating' | 'createdAt' | 'id', AnyColumn>): SQL =>
  sql`-${player.rating}, ${player.createdAt}, ${player.id}`;

/** The player's place, counted from 1. */
export async function rankOf(db: Database['db'], playerId: string): Promise<number> {
  const me = aliasedTable(players, 'me');
  const [row] = await db
    .select({ rank: count() })
    .from(players)
    .innerJoin(me, eq(me.id, playerId))
    .where(and(isOnLadder, sql`(${placeOf(players)}) <= (${placeOf(me)})`));
  return row?.rank ?? NaN;
}
