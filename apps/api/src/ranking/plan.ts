import { randomInt } from 'node:crypto';
import { arena1, MATCHES_PER_SERIES, MAX_OPPONENTS } from '@bot-arena/contracts';
import { ENGINE_VERSION } from '@bot-arena/engine';
import { aliasedTable, and, asc, eq, isNull, ne, sql } from 'drizzle-orm';
import type { Database } from '../database/client.ts';
import { matches, players, rankingRuns, series, versions } from '../database/schema.ts';
import type { PlannedSeries } from './play.ts';
import { limitWaits, lockRun } from './run.ts';
import type { Run } from './run.ts';

/** From the system's secure random numbers, so that nobody can guess one. */
export const randomSeed = (): string => randomInt(0x1000000).toString(16).padStart(6, '0');

/**
 * Chooses the run's opponents and seeds, and stores them all at once, unless that was done before.
 * From then on they stay as they are, however often the run is stopped, continued or retried.
 */
export function plan(
  { transaction }: Pick<Database, 'transaction'>,
  run: Run,
  createSeed: () => string,
): Promise<void> {
  return transaction(async (tx) => {
    await limitWaits(tx);
    await lockRun(tx, run);
    const { versionId } = run;
    const [planned] = await tx
      .select({ id: series.id })
      .from(series)
      .where(eq(series.versionId, versionId))
      .limit(1);
    if (planned) return;

    const [player] = await tx
      .select({ id: players.id, rating: players.rating })
      .from(players)
      .innerJoin(versions, eq(versions.playerId, players.id))
      .where(eq(versions.id, versionId));
    if (!player) throw new Error('The player is not there');
    // The closest ratings first. Between equals, whoever joined first.
    const opponents = await tx
      .select({ id: players.id, versionId: versions.id })
      .from(players)
      .innerJoin(versions, and(eq(versions.playerId, players.id), versions.active))
      .where(ne(players.id, player.id))
      .orderBy(
        sql`abs(${players.rating} - ${player.rating}::float8)`,
        asc(players.createdAt),
        asc(players.id),
      )
      .limit(MAX_OPPONENTS);
    if (opponents.length === 0) return;

    await tx
      .update(rankingRuns)
      .set({ ratingBefore: player.rating })
      .where(eq(rankingRuns.versionId, versionId));
    const stored = await tx
      .insert(series)
      .values(
        opponents.map((opponent, index) => ({
          ...{ versionId, playerId: player.id, position: index + 1 },
          ...{ opponentId: opponent.id, opponentVersionId: opponent.versionId },
        })),
      )
      .returning({ id: series.id });
    await tx.insert(matches).values(stored.flatMap(({ id }) => matchesOf(id, createSeed)));
  });
}

/** Ten matches on different seeds. The player is bot A in every other one, so in five. */
function matchesOf(seriesId: string, createSeed: () => string) {
  const seeds = new Set<string>();
  while (seeds.size < MATCHES_PER_SERIES) seeds.add(createSeed());
  return [...seeds].map((seed, index) => ({
    ...{ seriesId, position: index + 1, seed },
    ...{ mapId: arena1.id, engineVersion: ENGINE_VERSION },
    playerBot: index % 2 === 0 ? ('A' as const) : ('B' as const),
  }));
}

/** How many series the run has, and those that aren't finished, in their order. */
export async function readPlan(
  db: Database['db'],
  { versionId }: Run,
): Promise<{ total: number; open: PlannedSeries[] }> {
  const total = await db.$count(series, eq(series.versionId, versionId));
  const opponent = aliasedTable(versions, 'opponent');
  const rows = await db
    .select({
      id: series.id,
      playerId: series.playerId,
      opponentId: series.opponentId,
      script: versions.script,
      opponentScript: opponent.script,
    })
    .from(series)
    .innerJoin(versions, eq(versions.id, series.versionId))
    .innerJoin(opponent, eq(opponent.id, series.opponentVersionId))
    .where(and(eq(series.versionId, versionId), isNull(series.finishedAt)))
    .orderBy(asc(series.position));
  const games = await db
    .select({
      seriesId: matches.seriesId,
      match: { id: matches.id, seed: matches.seed, playerBot: matches.playerBot },
    })
    .from(matches)
    .innerJoin(series, eq(series.id, matches.seriesId))
    .where(eq(series.versionId, versionId))
    .orderBy(asc(matches.position));
  const open = rows.map((row) => ({
    ...row,
    matches: games.flatMap(({ seriesId, match }) => (seriesId === row.id ? [match] : [])),
  }));
  return { total, open };
}
