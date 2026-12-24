import { randomUUID } from 'node:crypto';
import { leaderboardSchema } from '@bot-arena/contracts';
import type { Outcome } from '@bot-arena/contracts';
import { eq, inArray, sql } from 'drizzle-orm';
import { expect } from 'vitest';
import { createApp } from '../src/app.ts';
import { openDatabase } from '../src/database/client.ts';
import type { Database } from '../src/database/client.ts';
import { updateDatabase } from '../src/database/migrations.ts';
import { players, rankingRuns, series, versions } from '../src/database/schema.ts';
import { finishSeries } from '../src/ranking/finish.ts';
import { rankOf } from '../src/ranking/order.ts';
import { plan, readPlan } from '../src/ranking/plan.ts';
import type { PlayedMatch } from '../src/ranking/play.ts';
import { claimRun } from '../src/ranking/run.ts';
import { databaseTest as it } from './databaseTest.ts';
import type { TestDatabase } from './databaseTest.ts';
import { addSeries, outcomes } from './matchesTest.ts';
import { addPlayer, enter } from './rankingTest.ts';

const appOf = ({ db, transaction }: Pick<TestDatabase, 'db' | 'transaction'>) =>
  createApp({ database: { db, transaction, isReachable: () => Promise.resolve(true) } });

async function read(database: Pick<TestDatabase, 'db' | 'transaction'>, query = '') {
  const response = await appOf(database).request(`/api/leaderboard${query}`);
  expect(response.status).toBe(200);
  return leaderboardSchema.parse(await response.json());
}

/** Ranks the player's version against everyone there is, with these results. */
async function rank(database: TestDatabase, playerId: string, results: Map<string, Outcome[]>) {
  const { db } = database;
  const run = { versionId: await enter(database, playerId), worker: randomUUID() };
  await claimRun(db, run.worker, run.versionId);
  await plan(database, run, () => randomUUID().slice(0, 6));
  const { open } = await readPlan(db, run);
  for (const one of open) {
    const played = one.matches.map(({ id, playerBot }, index): PlayedMatch => {
      const outcome = results.get(one.opponentId)?.[index];
      if (!outcome) throw new Error('This opponent has no results.');
      const other = playerBot === 'A' ? 'B' : 'A';
      return {
        ...{ id, playerBot, mapId: 'arena-1', engineVersion: '1.0.0', turns: 9 },
        ...{ reason: 'destroyed', logHash: 'a'.repeat(64) },
        winner: outcome === 'draw' ? null : outcome === 'win' ? playerBot : other,
      };
    });
    await finishSeries(database, run, one, played);
  }
  return open;
}

it('matches an example that was worked out by hand', async ({ database }) => {
  const { db } = database;
  const ann = await addPlayer(db, { joined: '2026-01-01' });
  const bob = await addPlayer(db, { joined: '2026-01-02' });
  const cat = await addPlayer(db, { joined: '2026-01-03' });
  const people = [ann.id, bob.id, cat.id];
  const names = await db.select().from(players).where(inArray(players.id, people));
  const nameOf = (id: string) => names.find((player) => player.id === id)?.name;
  // So that nobody plays Cat before she submits again.
  await db.update(versions).set({ active: false }).where(eq(versions.playerId, cat.id));

  // Ann (1200) against Bob (1200): 7 wins and a draw are 7.5 points, and 5 were expected.
  // 32 × (0.75 − 0.5) = 8, so Ann has 1208 and Bob 1192.
  await rank(database, ann.id, new Map([[bob.id, outcomes(7, 1)]]));
  // Cat (1200) meets Ann (1208) and then Bob (1192), who are as close, and Ann joined first.
  // Against Ann: 1 / (1 + 10^(8/400)) = 0.48849 is expected and 4 wins and a draw are 0.45.
  // 32 × (0.45 − 0.48849) = −1.232: Cat has 1198.768 and Ann 1209.232.
  // Against Bob: 1 / (1 + 10^(−6.768/400)) = 0.50974 is expected and 1 win and 9 losses are 0.1.
  // 32 × (0.1 − 0.50974) = −13.112: Cat has 1185.657 and Bob 1205.112.
  const [, last] = await rank(
    database,
    cat.id,
    new Map([
      [ann.id, outcomes(4, 1)],
      [bob.id, outcomes(1)],
    ]),
  );
  const entry = (rank: number, id: string, rating: number, seriesPlayed: number, rate: number) => ({
    ...{ rank, player: { id, name: nameOf(id), builtIn: false }, rating },
    ...{ seriesPlayed, winRate: rate },
  });
  const board = await read(database);
  expect(board).toMatchObject({
    ...{ page: 1, pageSize: 10, total: 3 },
    entries: [
      // 7 wins and then the 5 that Cat lost, in 20 matches.
      entry(1, ann.id, 1209, 2, 60),
      // 2 wins, since Ann lost 2, and 9 against Cat, in 20 matches.
      entry(2, bob.id, 1205, 2, 55),
      // 4 and 1 in 20 matches.
      entry(3, cat.id, 1186, 2, 25),
    ],
  });
  // "Watch latest": the last match of the last series.
  const [first, second, third] = board.entries.map(({ latestMatchId }) => latestMatchId);
  expect(second).toBe(last?.matches.at(-1)?.id);
  expect(third).toBe(second);
  expect(first).not.toBe(second);
  for (const { player, latestMatchId } of board.entries) {
    const response = await appOf(database).request(`/api/matches?player=${player.id}`);
    const { matches } = (await response.json()) as { matches: { id: string }[] };
    expect(latestMatchId).toBe(matches[0]?.id);
  }
  // The run ended with the same rank and rating.
  const [run] = await db
    .select()
    .from(rankingRuns)
    .where(eq(rankingRuns.status, 'ranked'))
    .orderBy(rankingRuns.ratingAfter);
  expect(run).toMatchObject({ rank: 3 });
  expect(run?.ratingAfter).toBeCloseTo(1185.657, 2);
});

it('rounds the win rate half up, and counts every match that was played', async ({ database }) => {
  const { db } = database;
  // Wins of 40 matches: 2.5%, 12.5%, 97.5%, and others that aren't halfway.
  const rates = [
    ...[
      [0, 0],
      [1, 3],
      [5, 13],
      [13, 33],
      [14, 35],
      [15, 38],
      [39, 98],
      [40, 100],
    ],
  ] as const;
  const house = [];
  for (let index = 0; index < 4; index += 1) house.push(await addPlayer(db));
  const wins = new Map<string, number>();
  for (const [won, rate] of rates) {
    const player = await addPlayer(db, { rating: 2000 });
    wins.set(player.id, rate);
    for (const [index, opponent] of house.entries()) {
      const count = Math.min(10, Math.max(0, won - index * 10));
      await addSeries(db, player, opponent, outcomes(count));
    }
  }
  const { entries } = await read(database);
  const shown = entries.filter(({ player }) => wins.has(player.id));
  expect(shown).toHaveLength(rates.length);
  for (const { player, winRate, seriesPlayed } of shown) {
    expect([winRate, seriesPlayed]).toEqual([wins.get(player.id), 4]);
  }
});

it('has everyone who submitted and the built-in bots, and nobody else', async ({ database }) => {
  const { db, url } = database;
  await updateDatabase(url);
  await db.insert(players).values({ googleSubject: 'visitor', name: 'visitor', rating: 9999 });
  const states = [];
  for (const status of ['ranking', 'failed', undefined] as const) {
    const { id, versionId } = await addPlayer(db);
    if (status) await db.insert(rankingRuns).values({ versionId, status });
    states.push(id);
  }
  const { total, entries } = await read(database);
  expect(total).toBe(6);
  const nothing = { rating: 1200, seriesPlayed: 0, winRate: null, latestMatchId: null };
  for (const entry of entries) expect(entry).toMatchObject(nothing);
  expect(
    entries
      .filter(({ player }) => player.builtIn)
      .map(({ player }) => player.name)
      .sort(),
  ).toEqual(['Charger', 'Hunter', 'Sentry']);
  expect(
    new Set(entries.filter(({ player }) => !player.builtIn).map(({ player }) => player.id)),
  ).toEqual(new Set(states));
});

it('has the order that a run’s rank goes by, also between equals', async ({ database }) => {
  const { db } = database;
  // Few different ratings and days, so that many are the same. Some only look the same.
  const ratings = [1200, 1200.4, 1200.25, 1199.75, 1300, -3, 0];
  let random = 7;
  const next = (count: number) => (random = (random * 48_271) % 2_147_483_647) % count;
  const added: { id: string; rating: number; joined: string }[] = [];
  for (let index = 0; index < 60; index += 1) {
    const [rating, joined] = [ratings[next(ratings.length)] ?? 0, `2026-01-0${1 + next(3)}`];
    const { id } = await addPlayer(db, { rating, joined });
    added.push({ id, rating, joined });
  }
  const [visitor] = await db
    .insert(players)
    .values({ googleSubject: 'visitor', rating: 5000 })
    .returning();
  const text = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  added.sort((a, b) => b.rating - a.rating || text(a.joined, b.joined) || text(a.id, b.id));

  for (const pageSize of [1, 7, 10, 50]) {
    const listed = [];
    for (let page = 1; page <= Math.ceil(60 / pageSize) + 1; page += 1) {
      const { entries, total } = await read(database, `?page=${page}&pageSize=${pageSize}`);
      expect(total).toBe(60);
      listed.push(...entries);
    }
    expect(listed.map(({ player }) => player.id)).toEqual(added.map(({ id }) => id));
    expect(listed.map(({ rank }) => rank)).toEqual(added.map((_, index) => index + 1));
  }
  for (const [index, { id }] of added.entries()) expect(await rankOf(db, id)).toBe(index + 1);
  expect(visitor).toBeDefined();
});

it('has a total that fits the entries while players join', async ({ database }) => {
  const { db } = database;
  const progress = { done: false };
  const joining = (async () => {
    for (let index = 0; index < 60; index += 1) await addPlayer(db);
    progress.done = true;
  })();
  // The contract's schema refuses a page with too many or too few entries for its total.
  while (!progress.done)
    await Promise.all([1, 2, 3].map((page) => read(database, `?page=${page}`)));
  await joining;
  expect((await read(database)).total).toBe(60);
});

it('and lists of matches use the indexes that are made for them', async ({ database }) => {
  const { db, url } = database;
  const [a, b] = [await addPlayer(db), await addPlayer(db)];
  await addSeries(db, a, b, outcomes(5));
  // In a table this small, Postgres would rather read all of it.
  await db.execute(
    sql.raw(`alter database ${new URL(url).pathname.slice(1)} set enable_seqscan = off`),
  );
  const used = async () => {
    const { rows } = await db.execute<{ name: string; used: boolean }>(sql`
      select indexrelname as name, idx_scan > 0 as used from pg_stat_user_indexes
      where indexrelname like 'series_finished_%' order by 1`);
    return rows;
  };
  const names = ['series_finished_by_opponent', 'series_finished_by_player'];
  for (const path of ['/api/leaderboard', `/api/matches?player=${a.id}`]) {
    // Its connections are new, so the setting counts for them, and they report before they close.
    await db.execute(sql`select pg_stat_reset()`);
    expect(await used()).toEqual(names.map((name) => ({ name, used: false })));
    const fresh: Database = openDatabase(url);
    try {
      expect((await appOf(fresh).request(path)).status).toBe(200);
    } finally {
      await fresh.close();
    }
    await expect
      .poll(used, { timeout: 10_000 })
      .toEqual(names.map((name) => ({ name, used: true })));
  }
  expect(await db.$count(series)).toBe(1);
});
