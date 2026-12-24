import { MATCHES_PER_SERIES } from '@bot-arena/contracts';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { Database } from '../database/client.ts';
import { matches, players, rankingRuns, series } from '../database/schema.ts';
import { ratingChange } from './elo.ts';
import { rankOf } from './order.ts';
import { pointsOf } from './play.ts';
import type { PlannedSeries, PlayedMatch } from './play.ts';
import { limitWaits, lockRun } from './run.ts';
import type { Run } from './run.ts';

type Db = Database['db'];

/**
 * Stores what a series' matches came to and updates both ratings, starting from what the two are at
 * this moment. The last series also ends the run. All of it happens, or nothing, and a series that
 * is finished already stays as it is, so it's safe to try again after a lost answer.
 */
export function finishSeries(
  { transaction }: Pick<Database, 'transaction'>,
  run: Run,
  { id, playerId, opponentId }: PlannedSeries,
  played: PlayedMatch[],
): Promise<void> {
  return transaction(async (tx) => {
    await limitWaits(tx);
    // Players before runs, and players by their ID, everywhere. In any other order, two
    // transactions could wait for each other.
    const rated = await tx
      .select({ id: players.id, rating: players.rating })
      .from(players)
      .where(inArray(players.id, [playerId, opponentId]))
      .orderBy(asc(players.id))
      .for('no key update');
    const ratings = new Map(rated.map((player) => [player.id, player.rating]));
    const rating = ratings.get(playerId);
    const opponentRating = ratings.get(opponentId);
    if (rating === undefined || opponentRating === undefined) throw new Error('No such player');

    const [open] = await tx
      .select({ id: series.id })
      .from(series)
      .where(and(eq(series.id, id), isNull(series.finishedAt)));
    if (!open) return;
    await lockRun(tx, run);

    await storeMatches(tx, id, played);
    const change = ratingChange(rating, opponentRating, pointsOf(played));
    const now = sql`clock_timestamp()`;
    await tx
      .update(series)
      .set({ finishedAt: now, opponentRating, ratingChange: change })
      .where(eq(series.id, id));
    const setRating = (player: string, value: number) =>
      tx.update(players).set({ rating: value }).where(eq(players.id, player));
    await setRating(playerId, rating + change);
    await setRating(opponentId, opponentRating - change);

    const left = await tx.$count(
      series,
      and(eq(series.versionId, run.versionId), isNull(series.finishedAt)),
    );
    const result =
      left === 0
        ? {
            status: 'ranked' as const,
            ratingAfter: rating + change,
            rank: await rankOf(tx, playerId),
          }
        : {};
    await tx
      .update(rankingRuns)
      .set({ heartbeatAt: now, attempts: 0, ...result })
      .where(eq(rankingRuns.versionId, run.versionId));
  });
}

/**
 * In one query, because both players' rows are locked meanwhile. All ten get the time of that query,
 * so in the order of `matches/finished.ts` no match is newer than one before it.
 */
async function storeMatches(tx: Db, seriesId: string, played: PlayedMatch[]): Promise<void> {
  const { rowCount } = await tx.execute(sql`
    update ${matches} set played_at = statement_timestamp(), map_id = r."mapId",
      engine_version = r."engineVersion", winner = r.winner, reason = r.reason, turns = r.turns,
      log_hash = r."logHash"
    from jsonb_to_recordset(${JSON.stringify(played)}::jsonb) as r(id uuid, "mapId" text,
      "engineVersion" text, winner text, reason text, turns int, "logHash" text)
    where matches.id = r.id and series_id = ${seriesId}`);
  if (rowCount !== MATCHES_PER_SERIES) throw new Error('A series has ten matches');
}
