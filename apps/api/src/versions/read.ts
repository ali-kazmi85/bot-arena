import { MATCHES_PER_SERIES, versionSchema } from '@bot-arena/contracts';
import type { Outcome, Version } from '@bot-arena/contracts';
import { and, asc, eq } from 'drizzle-orm';
import type { Database } from '../database/client.ts';
import { matches, players, rankingRuns, series, versions } from '../database/schema.ts';
import { isAbandoned } from '../ranking/run.ts';

type Db = Database['db'];
type Match = Pick<typeof matches.$inferSelect, 'id' | 'playerBot' | 'playedAt' | 'winner'>;

/**
 * The version, if it's this player's. For anyone else's, the database does the same as for one that
 * doesn't exist, so neither the answer nor how long it takes tells them apart. `abandoned` is whether
 * its run should go on, but nobody is working on it.
 */
export async function readVersion(
  db: Db,
  playerId: string,
  id: string,
): Promise<{ version: Version; abandoned: boolean } | undefined> {
  const [row] = await db
    .select({
      version: {
        id: versions.id,
        number: versions.number,
        botName: versions.botName,
        active: versions.active,
        script: versions.script,
      },
      status: rankingRuns.status,
      ratingBefore: rankingRuns.ratingBefore,
      ratingAfter: rankingRuns.ratingAfter,
      rank: rankingRuns.rank,
      abandoned: isAbandoned,
    })
    .from(versions)
    .leftJoin(rankingRuns, eq(rankingRuns.versionId, versions.id))
    .where(and(eq(versions.id, id), eq(versions.playerId, playerId)));
  if (!row) return undefined;
  const { version, status, ratingBefore, ratingAfter, rank, abandoned } = row;
  // After the status, so that a run which finishes in between has all that its status promises.
  const { finished, played, chosen } = await readSeries(db, id);

  const matchesPlayed = played.length;
  const rankings = {
    ranking: {
      status: 'ranking',
      matchesPlayed,
      matchesTotal: chosen === 0 ? null : chosen * MATCHES_PER_SERIES,
      series: finished,
    },
    ranked: {
      status: 'ranked',
      matchesPlayed,
      matchesWon: played.filter((match) => outcomeOf(match) === 'win').length,
      ratingBefore: ratingBefore === null ? null : Math.round(ratingBefore),
      ratingAfter: ratingAfter === null ? null : Math.round(ratingAfter),
      rank,
      series: finished,
    },
    failed: { status: 'failed', series: finished },
  };
  // A version is stored together with its run, so the default is only for the type.
  const ranking = rankings[status ?? 'ranking'];
  return { version: versionSchema.parse({ ...version, ranking }), abandoned };
}

/** The run's series that are finished, its matches that were played, and its number of opponents. */
async function readSeries(db: Db, versionId: string) {
  const rows = await db
    .select({
      id: series.id,
      opponentRating: series.opponentRating,
      ratingChange: series.ratingChange,
      opponent: { id: players.id, name: players.name, builtIn: players.builtIn },
      match: {
        id: matches.id,
        playerBot: matches.playerBot,
        playedAt: matches.playedAt,
        winner: matches.winner,
      },
    })
    .from(series)
    .innerJoin(players, eq(players.id, series.opponentId))
    .leftJoin(matches, eq(matches.seriesId, series.id))
    .where(eq(series.versionId, versionId))
    .orderBy(asc(series.position), asc(matches.position));

  const all = [...Map.groupBy(rows, (row) => row.id).values()];
  const points = { win: 1, draw: 0.5, loss: 0 };
  const finished = all.flatMap((group) => {
    const [{ opponent, opponentRating, ratingChange } = {}] = group;
    // Both are set when the series finishes.
    if (opponentRating == null || ratingChange == null) return [];
    const results = group.flatMap(({ match }) =>
      match ? [{ id: match.id, outcome: outcomeOf(match) }] : [],
    );
    return [
      {
        opponent,
        opponentRating: Math.round(opponentRating),
        matches: results,
        points: results.reduce((sum, { outcome }) => sum + points[outcome], 0),
        ratingChange: Math.round(ratingChange * 10) / 10,
      },
    ];
  });
  const played = rows.flatMap(({ match }) => (match?.playedAt ? [match] : []));
  return { finished, played, chosen: all.length };
}

/** From the side of the version that was ranked. */
function outcomeOf({ winner, playerBot }: Match): Outcome {
  if (winner === null) return 'draw';
  return winner === playerBot ? 'win' : 'loss';
}
