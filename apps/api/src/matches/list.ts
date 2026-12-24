import { MATCHES_PER_SERIES, MAX_MATCHES_LISTED, matchListSchema } from '@bot-arena/contracts';
import type { MatchList } from '@bot-arena/contracts';
import { and, desc, eq, lt, ne, or, sql } from 'drizzle-orm';
import type { Database } from '../database/client.ts';
import { matches, players, series } from '../database/schema.ts';
import { outcomeOf } from '../outcome.ts';
import { hasPlayer, latestSeries } from './finished.ts';

type Db = Database['db'];

/** One page and the match after it, wherever in a series the page starts. */
const SERIES_NEEDED = Math.ceil((MAX_MATCHES_LISTED + 1) / MATCHES_PER_SERIES) + 1;

/** A player's matches, newest first, or those older than `before` if that is one of them. */
export async function listMatches(db: Db, player: string, before?: string): Promise<MatchList> {
  const from = before === undefined ? undefined : await findMatch(db, player, before);
  if (before !== undefined && !from) return { matches: [], more: false };

  const latest = latestSeries(db, player, SERIES_NEEDED, from).as('latest');
  const rows = await db
    .select({
      id: matches.id,
      playedAt: matches.playedAt,
      wasPlayer: sql<boolean>`${series.playerId} = ${player}`,
      playerBot: matches.playerBot,
      opponent: { id: players.id, name: players.name, builtIn: players.builtIn },
      winner: matches.winner,
      reason: matches.reason,
      turns: matches.turns,
    })
    .from(latest)
    .innerJoin(series, eq(series.id, latest.id))
    .innerJoin(matches, eq(matches.seriesId, series.id))
    .innerJoin(
      players,
      eq(
        players.id,
        sql`case when ${series.playerId} = ${player} then ${series.opponentId} else ${series.playerId} end`,
      ),
    )
    .where(from && or(ne(series.id, from.id), lt(matches.position, from.position)))
    .orderBy(desc(series.finishedAt), desc(series.id), desc(matches.position))
    .limit(MAX_MATCHES_LISTED + 1);

  const listed = rows
    .slice(0, MAX_MATCHES_LISTED)
    .map(({ playedAt, wasPlayer, playerBot, winner, ...match }) => {
      const bot = wasPlayer ? playerBot : playerBot === 'A' ? 'B' : 'A';
      return { ...match, playedAt: playedAt?.toISOString(), bot, outcome: outcomeOf(winner, bot) };
    });
  return matchListSchema.parse({ matches: listed, more: rows.length > MAX_MATCHES_LISTED });
}

/** Where one of the player's matches is in their list. */
async function findMatch(db: Db, player: string, id: string) {
  const [match] = await db
    .select({ id: series.id, finishedAt: series.finishedAt, position: matches.position })
    .from(matches)
    .innerJoin(series, eq(series.id, matches.seriesId))
    .where(and(eq(matches.id, id), hasPlayer(player)));
  return match;
}
