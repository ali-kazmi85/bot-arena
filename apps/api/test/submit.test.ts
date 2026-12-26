import { apiErrors, MAX_LEVELS, MAX_NODES, meSchema, versionSchema } from '@bot-arena/contracts';
import type { Program, Statement } from '@bot-arena/contracts';
import { builtInPrograms, parseScript } from '@bot-arena/script';
import { sql } from 'drizzle-orm';
import { describe, expect } from 'vitest';
import { randomFrom, randomProgram, times } from '../../../packages/script/test/helpers.ts';
import { openDatabase } from '../src/database/client.ts';
import type { Database } from '../src/database/client.ts';
import { connect } from './database.ts';
import { hurryCommits, withProxy } from './databaseProxy.ts';
import type { TestDatabase } from './databaseTest.ts';
import { signInTest as it } from './signInTest.ts';
import type { Browser, World } from './signInTest.ts';
import {
  addUsed,
  controlClock,
  elsewhere,
  finishRuns,
  join,
  script,
  setClock,
  stored,
  submission,
  submit,
} from './versionsTest.ts';

const versionIn = async (response: Response) => versionSchema.parse(await response.json());
const meOf = async (browser: Browser) =>
  meSchema.parse(await (await browser.request('/api/me')).json());
const read = (browser: Browser, id: string) => browser.request(`/api/versions/${id}`);

/** Waits until so many queries wait for a lock. */
async function blocked(db: Pick<Database['db'], 'execute'>, count: number) {
  await expect
    .poll(async () => {
      const { rows } = await db.execute(sql`select from pg_stat_activity
        where datname = current_database() and wait_event_type = 'Lock'`);
      return rows.length;
    })
    .toBe(count);
}

/** As large as a script can be: every node is an `if` or in one, as deep as possible. */
function largestScript(): Program {
  let id = 0;
  const next = () => (id += 1);
  const nest = (level: number): Statement => ({
    id: next(),
    type: 'if',
    branches: [
      {
        condition: { id: next(), sensor: 'radar', value: 'behind' },
        body: level < MAX_LEVELS ? [nest(level + 1)] : [],
      },
    ],
    else: [],
  });
  return { astVersion: 1, body: times(MAX_NODES / (2 * MAX_LEVELS), () => nest(1)) };
}

describe('a valid submission', () => {
  it('becomes the next version and the active bot', async ({ world, database: { db } }) => {
    const browser = await join(world, '1');
    await submit(await join(world, '2'));
    expect((await meOf(browser)).activeVersion).toBeNull();

    for (const number of [1, 2, 3]) {
      const botName = `Bot ${number} 🤖`;
      const response = await submit(browser, { botName, script });
      expect(response.status).toBe(201);
      expect(response.headers.get('cache-control')).toBe('no-store');
      const version = await versionIn(response);
      expect(version).toEqual({
        id: version.id,
        number,
        botName,
        active: true,
        script,
        ranking: { status: 'ranking', matchesPlayed: 0, matchesTotal: null, series: [] },
      });
      const { id } = version;
      expect(await versionIn(await read(browser, id))).toEqual(version);
      expect((await meOf(browser)).activeVersion).toEqual({
        id,
        number,
        botName,
        status: 'ranking',
      });
      await finishRuns(db);
    }
    const own = (await stored(db)).filter(({ player }) => player === '1');
    expect(own.map(({ number, active }) => [number, active])).toEqual([
      [1, false],
      [2, false],
      [3, true],
    ]);
  });

  it('is given back exactly as it was checked', async ({ world, database: { db } }) => {
    const browser = await join(world, '1');
    const random = randomFrom(28);
    const text = 'loop 3 { # comment\n if radar is left { } else if scan is wall { } else { } }';
    const programs: Program[] = [
      ...Object.values(builtInPrograms),
      parseScript(text).program ?? script,
      largestScript(),
      { astVersion: 1, body: times(MAX_NODES, (index) => ({ id: index + 1, type: 'move' })) },
      { astVersion: 1, body: [] },
      ...times(20, () => randomProgram(random, 3, 5)),
    ];
    expect(JSON.stringify(largestScript()).length).toBeGreaterThan(20_000);
    for (const [index, program] of programs.entries()) {
      // The names have what JSON and SQL treat specially.
      const botName = `${index} "\\' \u2066 é {}`;
      const response = await submit(browser, { botName, script: program });
      expect(response.status).toBe(201);
      const { id } = await versionIn(response);
      const version = await versionIn(await read(browser, id));
      expect(version).toMatchObject({ number: index + 1, botName });
      // As text, so that the order of the fields counts too.
      expect(JSON.stringify(version.script)).toBe(JSON.stringify(program));
      await finishRuns(db);
      // Makes room in the day.
      await db.execute(sql`alter table versions disable trigger versions_keep`);
      await db.execute(sql`update versions set created_at = created_at - interval '2 days'`);
    }
  });

  it('has one form, whatever its text was', async ({ world }) => {
    const browser = await join(world, '1');
    const body = `{ "script" : {"body":[{"type":"move","id":1.0e0,"id":1}],"astVersion":1},
      "botName":"first", "botName":"\\u0062ot"}`;
    const response = await browser.request('/api/versions', {
      method: 'POST',
      body,
      headers: { 'content-type': 'application/json' },
    });
    const version = await versionIn(response);
    // The last of two fields with one name counts, as everywhere in JavaScript.
    expect(version.botName).toBe('bot');
    expect(JSON.stringify(version.script)).toBe('{"astVersion":1,"body":[{"id":1,"type":"move"}]}');
  });
});

describe('a submission is refused', () => {
  it('without a session or a display name', async ({ world, database: { db } }) => {
    const visitor = await submit(world.browser());
    expect(visitor.status).toBe(401);
    expect(await visitor.json()).toEqual({ error: 'signed-out' });

    const browser = world.browser();
    await browser.signIn('1');
    const nameless = await submit(browser);
    expect(nameless.status).toBe(409);
    expect(await nameless.json()).toEqual({ error: 'name-required' });
    expect(await stored(db)).toEqual([]);

    await browser.setName('nightshift');
    expect((await submit(browser)).status).toBe(201);
  });

  it('while a version is being ranked, so a second click costs nothing', async ({
    world,
    database: { db },
  }) => {
    const browser = await join(world, '1');
    const { id } = await versionIn(await submit(browser));
    for (const body of [submission, { ...submission, botName: 'Another' }]) {
      const response = await submit(browser, body);
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ error: 'ranking-in-progress', versionId: id });
    }
    expect(await stored(db)).toHaveLength(1);

    // Afterwards, the same script is a new version.
    await finishRuns(db);
    expect((await versionIn(await submit(browser))).number).toBe(2);
  });

  it('from the eleventh in a UTC day', async ({ world, database: { db, url } }) => {
    await controlClock(url, '2026-03-01T00:00:00Z');
    const browser = await join(world, '1');
    await addUsed(db, '1', 12, '2026-02-28T23:59:59.999Z');
    for (const number of times(10, (index) => index + 13)) {
      expect((await versionIn(await submit(browser))).number).toBe(number);
      await finishRuns(db);
    }
    for (const at of ['2026-03-01T00:00:00Z', '2026-03-01T23:59:59.999999Z']) {
      await setClock(db, at);
      const response = await submit(browser);
      expect(response.status).toBe(429);
      expect(await response.json()).toEqual({
        error: 'daily-limit',
        resetsAt: '2026-03-02T00:00:00.000Z',
      });
    }
    expect(await stored(db)).toHaveLength(22);
    // It's a limit for each player.
    expect((await submit(await join(world, '2'))).status).toBe(201);
    await setClock(db, '2026-03-02T00:00:00Z');
    expect((await versionIn(await submit(browser))).number).toBe(23);
  });

  it('by the day in which it’s stored, to the millisecond', async ({
    world,
    database: { db, url },
  }) => {
    await controlClock(url, '2026-12-31T23:59:59.9Z');
    const browser = await join(world, '1');
    await addUsed(db, '1', 9, '2026-12-31T00:00:00Z');
    // Rounded to a stored time, this would be the next day's.
    await setClock(db, '2026-12-31T23:59:59.999999Z');
    expect((await submit(browser)).status).toBe(201);
    expect((await stored(db)).at(-1)?.created).toBe('2026-12-31T23:59:59.999Z');
    await finishRuns(db);
    expect((await submit(browser)).status).toBe(429);

    // One that starts before midnight and has to wait until after it.
    const admin = await connect(url);
    try {
      await admin.query('begin; select from players for update');
      const waiting = submit(browser);
      await blocked(db, 1);
      await setClock(db, '2027-01-01T00:00:00Z');
      await admin.query('commit');
      expect((await versionIn(await waiting)).number).toBe(11);
      expect((await stored(db)).at(-1)?.created).toBe('2027-01-01T00:00:00.000Z');
    } finally {
      await admin.end();
    }
  });
});

describe('at the same moment, at two copies of the API', () => {
  /** Sends 20 submissions that are all under way before the first one can go on. */
  async function rush(browser: Browser, world: World, { db, url }: TestDatabase) {
    const databases = [openDatabase(url), openDatabase(url)];
    const admin = await connect(url);
    try {
      const browsers = databases.map((database) => elsewhere(browser, world, { database }));
      await admin.query('begin; select from players for update');
      const responses = times(20, (index) => {
        const copy = browsers[index % 2];
        if (!copy) throw new Error('There are two.');
        return submit(copy, { ...submission, botName: `Bot ${index}` });
      });
      // All the connections that the two can have.
      await blocked(db, 10);
      await admin.query('commit');
      return await Promise.all(responses);
    } finally {
      await admin.end();
      await Promise.all(databases.map((database) => database.close()));
    }
  }

  it('a player gets one new version, and the others say which', async ({ world, database }) => {
    const browser = await join(world, '1');
    const responses = await rush(browser, world, database);
    const [first, ...none] = await stored(database.db);
    expect(none).toEqual([]);
    expect(first).toMatchObject({ number: 1, active: true, status: 'ranking' });
    const refused = responses.filter(({ status }) => status !== 201);
    expect(refused).toHaveLength(19);
    for (const response of refused) {
      expect(await response.json()).toEqual({ error: 'ranking-in-progress', versionId: first?.id });
    }
  });

  it('the tenth of a day is accepted and none after it', async ({ world, database }) => {
    const { db } = database;
    const browser = await join(world, '1');
    await addUsed(db, '1', 9, new Date().toISOString());
    // Ranks each version at once, so that only the daily limit can refuse one.
    await db.execute(sql`create function finish() returns trigger language plpgsql
      as 'begin new.status = ''failed''; return new; end'`);
    await db.execute(sql`create trigger finish before insert on ranking_runs
      for each row execute function finish()`);
    const statuses = (await rush(browser, world, database)).map(({ status }) => status);
    expect(statuses.filter((status) => status === 201)).toHaveLength(1);
    expect(statuses.filter((status) => status === 429)).toHaveLength(19);
    const numbers = (await stored(db)).map(({ number }) => number);
    expect(numbers).toEqual(times(10, (index) => index + 1));
  });

  it('whoever reads always finds exactly one active version', async ({
    world,
    database: { db },
  }) => {
    const browser = await join(world, '1');
    await submit(browser);
    await finishRuns(db);
    const progress = { done: false };
    const seen = new Set<number>();
    const reading = (async () => {
      while (!progress.done) {
        const { rows } = await db.execute<{ number: number }>(
          sql`select number from versions where active`,
        );
        expect(rows).toHaveLength(1);
        seen.add(rows[0]?.number ?? 0);
      }
    })();
    try {
      for (const number of [2, 3, 4, 5, 6, 7, 8]) {
        expect((await versionIn(await submit(browser))).number).toBe(number);
        await finishRuns(db);
      }
    } finally {
      progress.done = true;
    }
    await reading;
    expect(seen.size).toBeGreaterThan(1);
  });
});

describe('when something goes wrong meanwhile', () => {
  it('nothing is stored, and the old version stays active', async ({ world, database: { db } }) => {
    const browser = await join(world, '1');
    await submit(browser);
    await finishRuns(db);
    const before = await stored(db);
    // The last write of a submission.
    await db.execute(sql`create function fail() returns trigger language plpgsql
      as 'begin raise exception ''no: My first bot''; end'`);
    await db.execute(sql`create trigger fail before insert on ranking_runs
      for each row execute function fail()`);
    const response = await submit(browser);
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'internal' });
    expect(await stored(db)).toEqual(before);
    expect(world.logged()).toBe('API: POST /api/versions failed (P0001).');

    await db.execute(sql`drop trigger fail on ranking_runs`);
    expect((await versionIn(await submit(browser))).number).toBe(2);
  });

  it('a version whose answer was lost is complete, and trying again leads to it', async ({
    world,
    database: { db, url },
  }) => {
    const browser = await join(world, '1');
    await db.execute(sql`create function wait() returns trigger language plpgsql
      as 'begin perform pg_advisory_xact_lock(1); return null; end'`);
    // Runs in the commit, which waits for as long as the test has this lock.
    await db.execute(sql`create constraint trigger wait after insert on ranking_runs
      deferrable initially deferred for each row execute function wait()`);
    let again = new Response();
    // Otherwise the commit would be canceled.
    await withProxy(url, { losesCancels: true }, async (proxy) => {
      hurryCommits(proxy, 1_000);
      const impatient = openDatabase(proxy.href);
      const admin = await connect(url);
      try {
        await admin.query('select pg_advisory_lock(1)');
        const response = await submit(elsewhere(browser, world, { database: impatient }));
        expect(response.status).toBe(500);
        expect(await response.json()).toEqual({ error: 'internal' });
        const waiting = submit(browser);
        // The commit waits for the test, and the second try for the commit.
        await blocked(db, 2);
        await admin.query('select pg_advisory_unlock(1)');
        again = await waiting;
      } finally {
        await admin.end();
        await impatient.close();
      }
    });
    expect(again.status).toBe(409);
    const { versionId } = apiErrors['ranking-in-progress'].body.parse(await again.json());
    expect(await versionIn(await read(browser, versionId))).toMatchObject({
      number: 1,
      active: true,
      script,
    });
    expect(await stored(db)).toHaveLength(1);
  });

  it('signing out doesn’t stop one that is under way, nor does a new name', async ({
    world,
    database: { db, url },
  }) => {
    const browser = await join(world, '1');
    const admin = await connect(url);
    try {
      await admin.query('begin; select from players for update');
      const waiting = submit(browser);
      await blocked(db, 1);
      const renamed = browser.setName('dayshift');
      await blocked(db, 2);
      const other = elsewhere(browser, world, {});
      expect((await other.signOut()).status).toBe(204);
      await admin.query('commit');
      expect((await waiting).status).toBe(201);
      expect((await renamed).status).toBe(200);
      expect((await submit(browser)).status).toBe(401);
    } finally {
      await admin.end();
    }
    expect(await stored(db)).toHaveLength(1);
  });
});
