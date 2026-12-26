import {
  DEFAULT_PAGE_SIZE,
  endpoints,
  leaderboardSchema,
  RECORD_HEADER,
  winRateOf,
} from '@bot-arena/contracts';
import type { Leaderboard } from '@bot-arena/contracts';
import { count, countDistinct, desc, eq, sql } from 'drizzle-orm';
import { unionAll } from 'drizzle-orm/pg-core';
import type { Hono } from 'hono';
import type { Database } from './database/client.ts';
import { matches, players, series } from './database/schema.ts';
import { check, queryOf } from './http.ts';
import { isOpponent, isPlayer, latestSeries } from './matches/finished.ts';
import { createLine } from './ranking/limit.ts';
import { isOnLadder, placeOf } from './ranking/order.ts';
import { sendRateLimited } from './rateLimit.ts';

type Db = Database['db'];

/**
 * How many pages are read at once. They take the database longer than anything else that a visitor
 * can ask for, and this leaves connections for everyone else.
 */
const CONNECTIONS = 2;
/** How many requests can wait for that. More than one visitor can have open, and about a second. */
export const MAX_WAITING = 200;
/** How long to wait when too many do, in seconds. */
const RETRY_AFTER = 5;

export function addLeaderboard(app: Hono, db: Db | undefined): void {
  const inLine = createLine(CONNECTIONS, MAX_WAITING);
  app.get(endpoints.getLeaderboard.path, async (c) => {
    const query = check(c, 'query', endpoints.getLeaderboard.query, queryOf(c));
    if ('refusal' in query) return query.refusal;
    const { page = 1, pageSize = DEFAULT_PAGE_SIZE } = query.value;
    if (!db) return c.json({ page, pageSize, total: 0, entries: [] } satisfies Leaderboard);
    const hasRecord = c.req.header(RECORD_HEADER.name) === RECORD_HEADER.value;
    const read = () => readPage(db, { page, pageSize, hasRecord });
    const board = await inLine(read, c.req.raw.signal);
    // Nobody hears the answer to one that is gone.
    return typeof board === 'string' ? sendRateLimited(c, RETRY_AFTER) : c.json(board);
  });
}

interface Asked {
  page: number;
  pageSize: number;
  /** Whether the page that asks knows `record`. An older one would refuse the whole answer. */
  hasRecord: boolean;
}

/** In one query, so that the total and the entries are from the same moment. */
async function readPage(db: Db, { page, pageSize, hasRecord }: Asked): Promise<Leaderboard> {
  const before = (page - 1) * pageSize;
  const ladder = db
    .select({ total: count().as('total') })
    .from(players)
    .where(isOnLadder);
  const total = ladder.as('ladder');
  const listed = db
    .select({
      id: players.id,
      name: players.name,
      builtIn: players.builtIn,
      rating: players.rating,
      createdAt: players.createdAt,
    })
    .from(players)
    .where(isOnLadder)
    .orderBy(placeOf(players))
    .limit(pageSize)
    .offset(before)
    .as('listed');

  // Each match counts for both of its players. In a finished series, all were played, so one without
  // a winner is a draw.
  const inRole = (role: ReturnType<typeof isPlayer>, won: ReturnType<typeof sql>) =>
    db
      .select({
        series: countDistinct(series.id).as('series'),
        won: sql<number>`count(*) filter (where ${won})`.as('won'),
        drawn: sql<number>`count(*) filter (where ${matches.winner} is null)`.as('drawn'),
        all: count().as('all'),
      })
      .from(series)
      .innerJoin(matches, eq(matches.seriesId, series.id))
      .where(role);
  const roles = unionAll(
    inRole(isPlayer(listed.id), sql`${matches.winner} = ${matches.playerBot}`),
    inRole(isOpponent(listed.id), sql`${matches.winner} <> ${matches.playerBot}`),
  ).as('roles');
  const played = db
    .select({
      series: sql<number>`sum(${roles.series})::int`.as('series_played'),
      won: sql<number>`sum(${roles.won})::int`.as('matches_won'),
      drawn: sql<number>`sum(${roles.drawn})::int`.as('matches_drawn'),
      all: sql<number>`sum(${roles.all})::int`.as('matches_played'),
    })
    .from(roles)
    .as('played');
  const newest = latestSeries(db, listed.id, 1).as('newest');
  const latest = db
    .select({ id: matches.id })
    .from(newest)
    .innerJoin(matches, eq(matches.seriesId, newest.id))
    .orderBy(desc(matches.position))
    .limit(1)
    .as('latest');

  const rows = await db
    .select({
      total: total.total,
      player: { id: listed.id, name: listed.name, builtIn: listed.builtIn },
      rating: listed.rating,
      seriesPlayed: played.series,
      won: played.won,
      drawn: played.drawn,
      all: played.all,
      latestMatchId: latest.id,
    })
    .from(total)
    .leftJoin(listed, sql`true`)
    .leftJoinLateral(played, sql`true`)
    .leftJoinLateral(latest, sql`true`)
    .orderBy(placeOf(listed));
  const entries = rows.flatMap(
    ({ player, rating, seriesPlayed, won, drawn, all, latestMatchId }, index) => {
      // Past the end there is one row, with only the total.
      if (!player || rating === null) return [];
      const record = { win: won, draw: drawn, loss: all - won - drawn };
      return [
        {
          rank: before + index + 1,
          player,
          rating: Math.round(rating),
          seriesPlayed,
          winRate: winRateOf(record),
          ...(hasRecord && { record }),
          latestMatchId,
        },
      ];
    },
  );
  return leaderboardSchema.parse({ page, pageSize, total: rows[0]?.total ?? 0, entries });
}
