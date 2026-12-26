import { createHash } from 'node:crypto';
import { builtInPrograms } from '@bot-arena/script';
import { asc, eq, sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, vi } from 'vitest';
import { openDatabase } from '../src/database/client.ts';
import type { Database } from '../src/database/client.ts';
import { updateDatabase } from '../src/database/migrations.ts';
import { matches, players, series } from '../src/database/schema.ts';
import { finishSeries } from '../src/ranking/finish.ts';
import { createRanking } from '../src/ranking/index.ts';
import { plan, readPlan } from '../src/ranking/plan.ts';
import type { PlayedMatch } from '../src/ranking/play.ts';
import { beat, claimRun } from '../src/ranking/run.ts';
import { readVersion } from '../src/versions/read.ts';
import { retry } from '../src/versions/retry.ts';
import { connect } from './database.ts';
import { hurryCommits, withProxy } from './databaseProxy.ts';
import { databaseTest as it } from './databaseTest.ts';
import {
  abandon,
  addPlayer,
  audit,
  countedSeeds,
  enter,
  rankingOf,
  ratingsOf,
  readRun,
} from './rankingTest.ts';

type Tables = Pick<Database, 'db' | 'transaction'>;

const times = <T>(count: number, make: (index: number) => T) =>
  Array.from({ length: count }, (_, index) => make(index));

let logged: () => string;
beforeEach(() => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  logged = () => log.mock.calls.flat().map(String).join('\n');
});
afterEach(() => {
  vi.restoreAllMocks();
});

const seriesOf = (db: Database['db'], versionId: string) =>
  db.select().from(series).where(eq(series.versionId, versionId)).orderBy(asc(series.position));

const sum = async (db: Database['db']) =>
  [...(await ratingsOf(db)).values()].reduce((total, rating) => total + rating, 0);

/** For a hang, not for speed: other test files keep the machine busy. */
const PATIENTLY = { timeout: 10_000, interval: 20 };

/** Waits until so many queries wait for a lock, in this test's database alone. */
const blocked = (db: Database['db'], count: number) =>
  expect
    .poll(async () => {
      const { rows } = await db.execute(sql`select from pg_stat_activity
        where datname = current_database() and wait_event_type = 'Lock'`);
      return rows.length;
    }, PATIENTLY)
    .toBe(count);

/** Ten results with this many wins and draws, for the matches of a planned series. */
function resultsOf(planned: { id: string; playerBot: 'A' | 'B' }[], wins: number, draws: number) {
  return planned.map(({ id, playerBot }, index): PlayedMatch => {
    const other = playerBot === 'A' ? 'B' : 'A';
    return {
      ...{ id, playerBot, mapId: 'arena-1', engineVersion: '1.0.0', turns: 9 },
      ...{ reason: 'destroyed', logHash: createHash('sha256').update(id).digest('hex') },
      winner: index < wins ? playerBot : index < wins + draws ? null : other,
    };
  });
}

/** A `database` whose worker dies at a transaction, by default its first: before, in or after it. */
function dying(database: Tables, moment: 'before' | 'inside' | 'after', at = 1) {
  const { promise: died, resolve: die } = Promise.withResolvers<undefined>();
  let count = 0;
  const transaction: Database['transaction'] = async (run) => {
    count += 1;
    if (count < at) return database.transaction(run);
    if (moment === 'after') await database.transaction(run);
    if (moment === 'inside') {
      const undone = database.transaction(async (tx) => {
        await run(tx);
        throw new Error('stopped');
      });
      await expect(undone).rejects.toThrow('stopped');
    }
    die(undefined);
    return new Promise<never>(() => undefined);
  };
  return { database: { db: database.db, transaction }, died };
}

describe('a run', () => {
  it('of the first player is against the three built-in bots', async ({ database }) => {
    const { db, url } = database;
    await updateDatabase(url);
    const [player] = await db
      .insert(players)
      .values({ googleSubject: '1', name: 'nightshift' })
      .returning();
    const versionId = await enter(database, player?.id ?? '');
    // Nothing is chosen before the version is stored.
    expect(await db.select().from(matches)).toEqual([]);
    await rankingOf(database)(versionId);

    const ranking = (await readVersion(db, player?.id ?? '', versionId))?.version.ranking;
    if (ranking?.status !== 'ranked') throw new Error('It is not ranked.');
    const names = ranking.series.map(({ opponent }) => opponent);
    expect(names.map(({ name }) => name).sort()).toEqual(['Charger', 'Hunter', 'Sentry']);
    expect(names.every(({ builtIn }) => builtIn)).toBe(true);
    expect(ranking).toMatchObject({ matchesPlayed: 30, ratingBefore: 1200 });
    const ratings = await ratingsOf(db);
    expect(ranking.ratingAfter).toBe(Math.round(ratings.get(player?.id ?? '') ?? NaN));
    const better = [...ratings.values()].filter((r) => r > (ratings.get(player?.id ?? '') ?? 0));
    expect(ranking.rank).toBe(better.length + 1);
    expect(await sum(db)).toBeCloseTo(4800, 9);
    await audit(db);
    expect(logged()).toBe('');
  });

  it('is against the five closest ratings, and whoever joined first of equals', async ({
    database,
  }) => {
    const { db } = database;
    const me = await addPlayer(db, { rating: 1300 });
    const far = await addPlayer(db, { rating: 1361 });
    const later = await addPlayer(db, { rating: 1240, joined: '2026-01-03' });
    const first = await addPlayer(db, { rating: 1360, joined: '2026-01-02' });
    const below = await addPlayer(db, { rating: 1299.5 });
    const same = await addPlayer(db, { rating: 1300 });
    const near = await addPlayer(db, { rating: 1300.75 });
    // Without a version, nobody can play them.
    await db.insert(players).values({ googleSubject: 'visitor', rating: 1300 });
    // Their first version is still being ranked, and they count like anyone.
    const entering = await addPlayer(db, { rating: 1350 });
    await db.execute(sql`insert into ranking_runs (version_id) values (${entering.versionId})`);

    const versionId = await enter(database, me.id);
    await rankingOf(database)(versionId);
    const opponents = (await seriesOf(db, versionId)).map(({ opponentId }) => opponentId);
    expect(opponents).toEqual([same, below, near, entering, first].map(({ id }) => id));
    expect(opponents).not.toContain(far.id);
    expect(opponents).not.toContain(later.id);
  });

  it('gives the ratings of 06-ranked-result.png for its results', async ({ database }) => {
    const { db } = database;
    const me = await addPlayer(db);
    const design = [
      [1216, 6, 1, 5.5],
      [1188, 7, 0, 5.6],
      [1231, 3, 2, -2.3],
      [1174, 7, 2, 8.0],
      [1240, 5, 1, 2.7],
    ] as const;
    const rivals: string[] = [];
    for (const [rating] of design) rivals.push((await addPlayer(db, { rating })).id);
    const versionId = await enter(database, me.id);
    const run = { versionId, worker: crypto.randomUUID() };
    await claimRun(db, run.worker, versionId);
    await plan(database, run, countedSeeds());
    const { open } = await readPlan(db, run);
    for (const [index, [, wins, draws]] of design.entries()) {
      const one = open.find(({ opponentId }) => opponentId === rivals[index]);
      if (!one) throw new Error('Not an opponent.');
      const played = resultsOf(one.matches, wins, draws);
      // Trying again, as after a lost answer, changes nothing.
      await finishSeries(database, run, one, played);
      await finishSeries(database, run, one, played);
    }
    const ranking = (await readVersion(db, me.id, versionId))?.version.ranking;
    if (ranking?.status !== 'ranked') throw new Error('It is not ranked.');
    expect(ranking).toMatchObject({ ratingBefore: 1200, ratingAfter: 1220, rank: 3 });
    for (const [index, [opponentRating, , , ratingChange]] of design.entries()) {
      const one = ranking.series.find(({ opponent }) => opponent.id === rivals[index]);
      expect(one).toMatchObject({ opponentRating, ratingChange });
    }
    const ratings = await ratingsOf(db);
    // As in 07-leaderboard.png, except that it has 1211 for the first one. The formula gives 1210.46.
    const shown = rivals.map((id) => Math.round(ratings.get(id) ?? NaN));
    expect([shown[0], shown[2], shown[4]]).toEqual([1210, 1233, 1237]);
    expect(await sum(db)).toBeCloseTo(1200 + 1216 + 1188 + 1231 + 1174 + 1240, 9);
  });

  it('keeps the rating for the next version, and an opponent’s version stays the same', async ({
    database,
  }) => {
    const { db } = database;
    const me = await addPlayer(db);
    const rival = await addPlayer(db);
    const first = await enter(database, me.id, builtInPrograms.charger);
    const { database: stopping, died } = dying(database, 'after');
    void rankingOf(stopping)(first);
    await died;
    // The opponent submits another version and changes their name, in the middle of the run.
    const newer = await enter(database, rival.id, builtInPrograms.sentry);
    await db.update(players).set({ name: 'renamed' }).where(eq(players.id, rival.id));
    await abandon(db);
    await rankingOf(database)(first);
    await rankingOf(database)(newer);

    const [one] = await seriesOf(db, first);
    expect(one?.opponentVersionId).toBe(rival.versionId);
    expect((await seriesOf(db, newer))[0]?.opponentVersionId).toBe(first);
    const rating = (await ratingsOf(db)).get(me.id);
    expect(rating).not.toBe(1200);
    const second = await enter(database, me.id);
    expect((await ratingsOf(db)).get(me.id)).toBe(rating);
    await rankingOf(database)(second);
    expect((await readRun(db, second)).ratingBefore).toBe(rating);
    await audit(db);
    const names = (await readVersion(db, me.id, first))?.version.ranking.series;
    expect(names?.map(({ opponent }) => opponent.name)).toEqual(['renamed']);
  });
});

describe('a run that is stopped', () => {
  /** Two databases with this in them are the same, apart from the IDs. */
  async function fill(database: Tables) {
    const rivals = [];
    for (const rating of [1210, 1180, 1250]) {
      const script = rating > 1200 ? builtInPrograms.charger : builtInPrograms.sentry;
      rivals.push(await addPlayer(database.db, { rating, script }));
    }
    const me = await addPlayer(database.db);
    const all = [me, ...rivals].map(({ id }) => id);
    const versionId = await enter(database, me.id);
    return { versionId, all };
  }
  const ratings = async (db: Database['db'], all: string[]) => {
    const found = await ratingsOf(db);
    return all.map((id) => found.get(id));
  };

  it('at any step ends with the ratings it would have had', async ({ database }) => {
    const { db } = database;
    const { versionId, all } = await fill(database);
    const createSeed = countedSeeds();
    const progress: string[] = [];
    // Choosing the opponents, and then three series. Each worker first looks for the opponents.
    for (const step of times(4, (index) => index)) {
      for (const moment of ['before', 'inside', 'after'] as const) {
        const { database: stopping, died } = dying(database, moment, step === 0 ? 1 : 2);
        // A new try starts with the same seeds only so that they can be compared below.
        const seeds = step === 0 ? countedSeeds() : createSeed;
        void rankingOf(stopping, { createSeed: seeds })(versionId);
        await died;
        const finished = (await seriesOf(db, versionId)).filter((one) => one.finishedAt).length;
        const { status } = await readRun(db, versionId);
        progress.push(`${status} ${finished}`);
        await audit(
          db,
          new Map(all.map((id, index) => [id, [1200, 1210, 1180, 1250][index] ?? 0])),
        );
        await abandon(db);
      }
    }
    expect(progress).toEqual([
      ...['ranking 0', 'ranking 0', 'ranking 0', 'ranking 0', 'ranking 0', 'ranking 1'],
      ...['ranking 1', 'ranking 1', 'ranking 2', 'ranking 2', 'ranking 2', 'ranked 3'],
    ]);
    const stopped = await ratings(db, all);

    // The same without a stop.
    const other = await fill(database);
    await db.execute(sql`update versions set active = false where player_id in
      (${sql.join(
        all.map((id) => sql`${id}::uuid`),
        sql`, `,
      )})`);
    await rankingOf(database, { createSeed: countedSeeds() })(other.versionId);
    expect(await ratings(db, other.all)).toEqual(stopped);
    expect(stopped).not.toEqual([1200, 1210, 1180, 1250]);
  });

  it('is left alone while its worker is alive, and then taken by exactly one', async ({
    database,
  }) => {
    const { db } = database;
    const { versionId } = await fill(database);
    const { database: stopping, died } = dying(database, 'before');
    void rankingOf(stopping)(versionId);
    await died;
    const { worker } = await readRun(db, versionId);
    await rankingOf(database)(versionId);
    expect(await readRun(db, versionId)).toMatchObject({ worker, status: 'ranking' });

    await abandon(db);
    const claims = await Promise.all(times(10, () => claimRun(db, crypto.randomUUID(), versionId)));
    expect(claims.filter(Boolean)).toHaveLength(1);
    await abandon(db);
    const oldest = await Promise.all(times(10, () => claimRun(db, crypto.randomUUID())));
    expect(oldest.filter(Boolean)).toHaveLength(1);
    // Whoever was replaced can't show life for it any more.
    const before = await readRun(db, versionId);
    await beat(db, [worker ?? '', crypto.randomUUID()]);
    expect(await readRun(db, versionId)).toEqual(before);
  });

  it('is finished by the next worker for anyone', async ({ database }) => {
    const { db } = database;
    const { versionId: left } = await fill(database);
    await abandon(db);
    // As a run was stored before there was any ranking.
    expect(await readRun(db, left)).toMatchObject({ worker: null });
    const { versionId } = await fill(database);
    await rankingOf(database)(versionId);
    expect(await readRun(db, left)).toMatchObject({ status: 'ranked' });
    expect(await readRun(db, versionId)).toMatchObject({ status: 'ranked' });
  });

  it('isn’t played on by a worker that wakes up after it was replaced', async ({ database }) => {
    const { db } = database;
    const { versionId, all } = await fill(database);
    const start = await ratingsOf(db);
    const { promise: awake, resolve: wake } = Promise.withResolvers<undefined>();
    const { promise: asleep, resolve: stopped } = Promise.withResolvers<undefined>();
    let count = 0;
    // Sleeps with a played series that isn't stored.
    const sleeper = rankingOf({
      db,
      transaction: async (run) => {
        count += 1;
        if (count === 3) {
          stopped(undefined);
          await awake;
        }
        return database.transaction(run);
      },
    })(versionId);
    await asleep;
    await abandon(db);
    const { database: second, died } = dying(database, 'before');
    void rankingOf(second)(versionId);
    await died;
    const before = await ratings(db, all);
    wake(undefined);
    await sleeper;
    // The new worker has it, although it hasn't stored anything yet.
    expect(await ratings(db, all)).toEqual(before);
    expect(count).toBe(3);
    await abandon(db);
    await rankingOf(database)(versionId);
    await audit(db, start);
    expect(await readRun(db, versionId)).toMatchObject({ status: 'ranked' });
  });

  it('too often without getting anywhere fails, and can be retried', async ({ database }) => {
    const { db } = database;
    const { versionId, all } = await fill(database);
    for (const attempts of [1, 2, 3, 4, 5]) {
      const { database: stopping, died } = dying(database, 'before');
      void rankingOf(stopping)(versionId);
      await died;
      expect(await readRun(db, versionId)).toMatchObject({ status: 'ranking', attempts });
      await db.execute(sql`update ranking_runs set heartbeat_at = now() - interval '1 minute'`);
    }
    await rankingOf(database)(versionId);
    expect(await readRun(db, versionId)).toMatchObject({ status: 'failed' });
    expect(await retry(database, all[0] ?? '', versionId)).toBeUndefined();
    await rankingOf(database)(versionId);
    expect(await readRun(db, versionId)).toMatchObject({ status: 'ranked', attempts: 0 });
  });
});

describe('several runs at once', () => {
  it('lose no rating update, on two copies of the API', async ({ database }) => {
    const { db, url } = database;
    await updateDatabase(url);
    const runs = [];
    for (const index of times(12, (at) => at)) {
      const player = await addPlayer(db, { joined: `2027-01-${10 + index}` });
      runs.push(await enter(database, player.id, Object.values(builtInPrograms)[index % 3]));
    }
    const copies = [openDatabase(url), openDatabase(url)];
    try {
      const workers = copies.map((copy) => rankingOf(copy));
      // Each run is started on both.
      await Promise.all(runs.flatMap((id) => workers.map((rank) => rank(id))));
    } finally {
      await Promise.all(copies.map((copy) => copy.close()));
    }
    for (const id of runs) {
      expect(await readRun(db, id)).toMatchObject({ status: 'ranked' });
      expect(await seriesOf(db, id)).toHaveLength(5);
    }
    expect(await sum(db)).toBeCloseTo(15 * 1200, 8);
    await audit(db);
    // On a busy machine, a step can wait too long for another one's lock. Then it's tried again.
    const lines = logged().split('\n');
    expect(lines.filter((line) => line !== 'Ranking: trying again (55P03).').join('')).toBe('');
  });
});

describe('when something goes wrong', () => {
  async function start(database: Tables, rivals = 2) {
    for (const rating of times(rivals, (index) => 1210 + index)) {
      await addPlayer(database.db, { rating });
    }
    const me = await addPlayer(database.db);
    return { me: me.id, versionId: await enter(database, me.id) };
  }

  it('without anyone to play against, a run fails', async ({ database }) => {
    const { versionId } = await start(database, 0);
    await rankingOf(database)(versionId);
    expect(await readRun(database.db, versionId)).toMatchObject({ status: 'failed' });
    expect(logged()).toBe(`Ranking: version ${versionId} failed (unknown).`);
  });

  it('with a script that can’t be played, it keeps what it finished until a retry', async ({
    database,
  }) => {
    const { db } = database;
    const { me, versionId } = await start(database);
    const [, second] = await db.select().from(players).orderBy(asc(players.rating)).offset(1);
    const id = second?.id ?? '';
    const damage = (script: unknown) =>
      db.execute(
        sql`update versions set script = ${JSON.stringify(script)}::jsonb where player_id = ${id}`,
      );
    await db.execute(sql`alter table versions disable trigger versions_keep`);
    await damage({ astVersion: 1, body: [{ id: 1, type: 'hidden words' }] });
    await rankingOf(database)(versionId);
    expect(await readRun(db, versionId)).toMatchObject({ status: 'failed' });
    // It isn't tried again, and nothing of the script is in the log.
    expect(logged()).toBe(`Ranking: version ${versionId} failed (unknown).`);
    const before = await seriesOf(db, versionId);
    expect(before.map(({ finishedAt }) => finishedAt !== null)).toEqual([true, false]);
    const planned = await db.select({ id: matches.id, seed: matches.seed }).from(matches);

    await damage(builtInPrograms.sentry);
    expect(await retry(database, me, versionId)).toBeUndefined();
    await rankingOf(database)(versionId);
    expect(await readRun(db, versionId)).toMatchObject({ status: 'ranked' });
    expect((await seriesOf(db, versionId))[0]).toEqual(before[0]);
    const after = await db.select({ id: matches.id, seed: matches.seed }).from(matches);
    expect(new Set(after.map((match) => JSON.stringify(match)))).toEqual(
      new Set(planned.map((match) => JSON.stringify(match))),
    );
  });

  it('a commit whose answer got lost counts once', async ({ database }) => {
    const { db, url } = database;
    const { versionId } = await start(database);
    const first = await ratingsOf(db);
    await db.execute(sql`create function wait() returns trigger language plpgsql
      as 'begin perform pg_advisory_xact_lock(1); return null; end'`);
    // Runs in the commit of the first series, which waits for as long as the test has this lock.
    await db.execute(sql`create constraint trigger wait after update on series
      deferrable initially deferred for each row when (new.position = 1) execute function wait()`);
    // Otherwise the commit would be canceled.
    await withProxy(url, { losesCancels: true }, async (proxy) => {
      hurryCommits(proxy, 500);
      const impatient = openDatabase(proxy.href);
      const admin = await connect(url);
      try {
        await admin.query('select pg_advisory_lock(1)');
        // It gives up on the commit after 0.5 s and on that connection a second later.
        const running = rankingOf(impatient)(versionId);
        // The next try starts while the first one is still going on, and waits for its locks.
        await blocked(db, 2);
        expect((await seriesOf(db, versionId))[0]?.finishedAt).toBeNull();
        await admin.query('select pg_advisory_unlock(1)');
        await running;
      } finally {
        await admin.end();
        await impatient.close();
      }
    });
    expect(logged()).toMatch(/^Ranking: trying again/);
    expect(await readRun(db, versionId)).toMatchObject({ status: 'ranked' });
    await audit(db, first);
  });

  it('a locked player or a lost connection only makes it try again', async ({ database }) => {
    const { db, url } = database;
    const { versionId } = await start(database);
    const first = await ratingsOf(db);
    const admin = await connect(url);
    let tries = 0;
    try {
      await admin.query('begin; select from players for update');
      await rankingOf(database, {
        wait: async () => {
          tries += 1;
          // Whoever is connected loses it once, and then the lock goes.
          if (tries === 1)
            await admin.query(`commit; select pg_terminate_backend(pid)
            from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid()`);
        },
      })(versionId);
    } finally {
      await admin.end();
    }
    expect(logged()).toContain('Ranking: trying again (55P03).');
    expect(await readRun(db, versionId)).toMatchObject({ status: 'ranked' });
    await audit(db, first);
  });

  it('runs that wait for the database leave connections for everyone else', async ({
    database,
  }) => {
    const { db, url } = database;
    const { versionId } = await start(database);
    const versionIds = [versionId];
    while (versionIds.length < 8) {
      versionIds.push(await enter(database, (await addPlayer(db)).id));
    }
    const api = openDatabase(url);
    const admin = await connect(url);
    try {
      await admin.query('begin; select from players for update');
      const runs = Promise.all(versionIds.map(rankingOf(api)));
      // Both connections that ranking may use wait for the lock.
      await blocked(db, 2);
      expect(await api.isReachable()).toBe(true);
      await admin.query('commit');
      await runs;
    } finally {
      await admin.end();
      await api.close();
    }
    for (const id of versionIds) {
      expect(await readRun(db, id)).toMatchObject({ status: 'ranked' });
    }
  });

  it('a step that never works makes it fail, and the ratings stay', async ({ database }) => {
    const { db } = database;
    const { me, versionId } = await start(database);
    const first = await ratingsOf(db);
    // The last write of the two ratings.
    await db.execute(sql`create function fail() returns trigger language plpgsql
      as 'begin raise exception ''no: Mine''; end'`);
    await db.execute(sql`create trigger fail before update of rating on players for each row
      when (old.rating > 1205) execute function fail()`);
    const waits: number[] = [];
    await rankingOf(database, {
      wait: (milliseconds) => {
        waits.push(milliseconds);
        return Promise.resolve();
      },
    })(versionId);
    expect(waits).toEqual([250, 500, 1000, 2000, 4000]);
    expect(await readRun(db, versionId)).toMatchObject({ status: 'failed' });
    expect(await ratingsOf(db)).toEqual(first);
    const played = await db.select({ at: matches.playedAt }).from(matches);
    expect(played.every(({ at }) => at === null)).toBe(true);
    expect(logged()).toContain(`Ranking: version ${versionId} failed (P0001).`);
    expect(logged()).not.toContain('Mine');
    // It doesn't stop the player.
    await enter(database, me);
  });

  it('a database that is gone leaves the run for later', async ({ database }) => {
    const { db } = database;
    const { versionId } = await start(database);
    const gone = openDatabase('postgres://me:s3cret@127.0.0.1:1/arena');
    await rankingOf(gone)(versionId);
    await gone.close();
    expect(logged()).toContain('Ranking: stopped (ECONNREFUSED).');
    expect(await readRun(db, versionId)).toMatchObject({ status: 'ranking', worker: null });
  });
});

describe('a worker', () => {
  /** The same database, and how many updates were made with it outside transactions. */
  function counting(database: Tables) {
    const count = { updates: 0 };
    const db = new Proxy(database.db, {
      get: (target, key) => {
        if (key === 'update') count.updates += 1;
        return Reflect.get(target, key) as unknown;
      },
    });
    return { count, counted: { ...database, db } };
  }

  it('shows that it is alive while all steps wait, so nobody takes its run', async ({
    database,
  }) => {
    const { db } = database;
    await addPlayer(db);
    const versionIds: string[] = [];
    while (versionIds.length < 3) {
      versionIds.push(await enter(database, (await addPlayer(db)).id));
    }
    const { count, counted } = counting(database);
    // Once all three have their opponents, no step gets on until the test says so.
    const { promise: released, resolve: release } = Promise.withResolvers<undefined>();
    let waiting = 0;
    const transaction: Database['transaction'] = async (run) => {
      const planned = await db.selectDistinct({ id: series.versionId }).from(series);
      if (planned.length === versionIds.length) {
        waiting += 1;
        await released;
      }
      return database.transaction(run);
    };
    const rank = rankingOf({ ...counted, transaction }, { beatEvery: 20 });
    const running = Promise.all(versionIds.map(rank));
    try {
      // Two have the connections that steps can use, and the third waits behind them.
      await expect.poll(() => waiting, PATIENTLY).toBe(2);
      for (const versionId of versionIds) {
        const seen = async () => (await readRun(db, versionId)).heartbeatAt.getTime();
        const last = await seen();
        await expect.poll(seen, PATIENTLY).toBeGreaterThan(last);
        expect(await claimRun(db, crypto.randomUUID(), versionId)).toBeUndefined();
      }
      expect(waiting).toBe(2);
    } finally {
      release(undefined);
      await running;
    }
    // It's quiet afterwards.
    const { updates } = count;
    await db.execute(sql`select pg_sleep(0.2)`);
    expect(count.updates).toBe(updates);
    for (const versionId of versionIds) {
      expect(await readRun(db, versionId)).toMatchObject({ status: 'ranked', attempts: 0 });
    }
  });

  it('is asked for once, however often an abandoned run is looked at', async ({ database }) => {
    const { db } = database;
    await addPlayer(db);
    const me = await addPlayer(db);
    const versionId = await enter(database, me.id);
    await abandon(db);
    const { count, counted } = counting(database);
    const { resume } = createRanking(counted);
    await Promise.all(times(200, () => resume(versionId)));
    // To pick it up, and to look for another one afterwards.
    expect(count.updates).toBe(2);
    expect(await readRun(db, versionId)).toMatchObject({ status: 'ranked' });
  });
});
