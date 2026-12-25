import { createHash } from 'node:crypto';
import { arena1 } from '@bot-arena/contracts';
import type { Program } from '@bot-arena/contracts';
import { isEngineVersion, playMatch, serializeLog } from '@bot-arena/engine';
import { builtInPrograms } from '@bot-arena/script';
import { aliasedTable, asc, eq, isNotNull, sql } from 'drizzle-orm';
import { expect } from 'vitest';
import type { Database } from '../src/database/client.ts';
import { matches, players, rankingRuns, series, versions } from '../src/database/schema.ts';
import { createRanking } from '../src/ranking/index.ts';
import type { RankingOptions } from '../src/ranking/index.ts';
import { submit } from '../src/versions/submit.ts';

type Db = Database['db'];
type Tables = Pick<Database, 'db' | 'transaction'>;

const scripts = Object.values(builtInPrograms);
let added = 0;

/** A player with an active version that isn't waiting to be ranked. */
export async function addPlayer(
  db: Db,
  { rating = 1200, script, joined = '2026-01-01' }: PlayerOptions = {},
) {
  added += 1;
  const [player] = await db
    .insert(players)
    .values({
      ...{ googleSubject: `added-${added}`, name: `added_${added}`, rating },
      createdAt: new Date(joined),
    })
    .returning({ id: players.id });
  if (!player) throw new Error('The player is not there.');
  const program = script ?? scripts[added % scripts.length] ?? builtInPrograms.hunter;
  const [version] = await db
    .insert(versions)
    .values({
      ...{ playerId: player.id, number: 1, active: true },
      ...{ botName: `Secret bot ${added}`, script: program },
    })
    .returning({ id: versions.id });
  if (!version) throw new Error('The version is not there.');
  return { id: player.id, versionId: version.id };
}

interface PlayerOptions {
  rating?: number;
  script?: Program;
  joined?: string;
}

/** Submits a version without the API's routes, and returns its ID. */
export async function enter(
  database: Tables,
  playerId: string,
  script: Program = builtInPrograms.hunter,
): Promise<string> {
  const result = await submit(database, playerId, { botName: 'Mine', script });
  if ('refusal' in result) throw new Error(result.refusal.error);
  return result.version.id;
}

/** Seeds in a fixed order, so that two databases get the same matches. */
export function countedSeeds(next = 1) {
  return () => (next++ * 7919).toString(16).padStart(6, '0').slice(-6);
}

/**
 * Ranks versions like a process of its own, but doesn't wait between two tries. It shows no sign of
 * life by itself, because the workers that a test stops would go on with that.
 */
export const rankingOf = (database: Tables, options: RankingOptions = {}) =>
  createRanking(database, { wait: () => Promise.resolve(), beatEvery: 1e9, ...options }).start;

export async function readRun(db: Db, versionId: string) {
  const [run] = await db.select().from(rankingRuns).where(eq(rankingRuns.versionId, versionId));
  if (!run) throw new Error('There is no such run.');
  return run;
}

/** Makes every run look as if its worker had died long ago. */
export const abandon = (db: Db) =>
  db.execute(sql`update ranking_runs set heartbeat_at = heartbeat_at - interval '1 minute',
    attempts = 0 where status = 'ranking'`);

export async function ratingsOf(db: Db): Promise<Map<string, number>> {
  const rows = await db.select({ id: players.id, rating: players.rating }).from(players);
  return new Map(rows.map(({ id, rating }) => [id, rating]));
}

/**
 * Works out every rating again, from nothing but the scripts, seeds and sides that are stored, and
 * compares it with what is there: each finished series counted once, on the ratings of its moment.
 * `start` has the ratings from before any series, if they weren't all 1200.
 */
export async function audit(db: Db, start = new Map<string, number>()): Promise<void> {
  const ratings = new Map([...(await ratingsOf(db)).keys()].map((id) => [id, 1200]));
  for (const [id, rating] of start) ratings.set(id, rating);
  const opponent = aliasedTable(versions, 'opponent');
  const rows = await db
    .select({ series, own: versions.script, other: opponent.script })
    .from(series)
    .innerJoin(versions, eq(versions.id, series.versionId))
    .innerJoin(opponent, eq(opponent.id, series.opponentVersionId))
    .where(isNotNull(series.finishedAt))
    .orderBy(asc(series.finishedAt));
  const all = await db.select().from(matches).orderBy(asc(matches.position));
  for (const { series: one, own, other } of rows) {
    const played = all.filter(({ seriesId }) => seriesId === one.id);
    expect(played).toHaveLength(10);
    expect(new Set(played.map(({ seed }) => seed)).size).toBe(10);
    expect(played.map(({ playerBot }) => playerBot).join('')).toBe('ABABABABAB');
    let points = 0;
    const [version = ''] = new Set(played.map(({ engineVersion }) => engineVersion));
    if (!isEngineVersion(version)) throw new Error('There is no such engine.');
    for (const { seed, playerBot, winner, reason, turns, logHash, engineVersion } of played) {
      expect(engineVersion).toBe(version);
      const scripts = playerBot === 'A' ? { A: own, B: other } : { A: other, B: own };
      const { log } = playMatch({ map: arena1, seed, scripts }, version);
      expect(log.result).toEqual({ winner, reason, turns });
      expect(createHash('sha256').update(serializeLog(log)).digest('hex')).toBe(logHash);
      points += winner === playerBot ? 1 : winner === null ? 0.5 : 0;
    }
    const before = ratings.get(one.playerId) ?? NaN;
    const against = ratings.get(one.opponentId) ?? NaN;
    // Not by the code that is being tested.
    const change = 32 * (points / 10 - 1 / (1 + Math.pow(10, (against - before) / 400)));
    expect(one.opponentRating).toBe(against);
    expect(one.ratingChange).toBeCloseTo(change, 9);
    ratings.set(one.playerId, before + (one.ratingChange ?? NaN));
    ratings.set(one.opponentId, against - (one.ratingChange ?? NaN));
  }
  expect(await ratingsOf(db)).toEqual(ratings);
}
