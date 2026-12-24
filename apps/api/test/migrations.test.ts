import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inspect } from 'node:util';
import type { Client } from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import { applyMigrations } from '../src/database/migrations.ts';
import { connect, postgres, withDatabase } from './database.ts';

const folders: string[] = [];
afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

type Migration = [when: number, sql: string];

/** A Drizzle migrations folder. */
function migrations(...entries: Migration[]): string {
  const folder = mkdtempSync(join(tmpdir(), 'bot-arena-migrations-'));
  folders.push(folder);
  mkdirSync(join(folder, 'meta'));
  const journal = entries.map(([when, sql], idx) => {
    const tag = `${String(idx).padStart(4, '0')}_${when}`;
    writeFileSync(join(folder, `${tag}.sql`), sql);
    return { idx, version: '7', when, tag, breakpoints: true };
  });
  writeFileSync(
    join(folder, 'meta/_journal.json'),
    JSON.stringify({ version: '7', dialect: 'postgresql', entries: journal }),
  );
  return folder;
}

/** The error `applyMigrations` ends with, and everything Node would print for it. */
async function failure(url: string, options?: Parameters<typeof applyMigrations>[1]) {
  const error: unknown = await applyMigrations(url, options).then(
    () => undefined,
    (reason: unknown) => reason,
  );
  if (!(error instanceof Error)) throw new Error('the migration did not fail');
  return { message: error.message, printed: inspect(error, { depth: null, showHidden: true }) };
}

const ask = async (client: Client, query: string) =>
  (await client.query<unknown[]>({ text: query, rowMode: 'array' })).rows.flat();

async function rows(url: string, query: string): Promise<unknown[]> {
  const client = await connect(url);
  try {
    return await ask(client, query);
  } finally {
    await client.end();
  }
}

const first: Migration = [1, 'create table bots (name text)'];
const second: Migration = [
  2,
  `alter table bots add column wins int;--> statement-breakpoint
insert into bots values ('hunter', 3)`,
];
const third: Migration = [3, 'update bots set wins = wins + 1'];

describe.skipIf(postgres === undefined)('with a database', () => {
  it('applies new migrations in order, and each one only once', async () => {
    await withDatabase(async (url) => {
      await applyMigrations(url, { folder: migrations(first, second) });
      expect(await rows(url, 'select name, wins from bots')).toEqual(['hunter', 3]);

      const folder = migrations(first, second, third);
      await applyMigrations(url, { folder });
      await applyMigrations(url, { folder });
      expect(await rows(url, 'select name, wins from bots')).toEqual(['hunter', 4]);
    });
  });

  it("applies this project's own migrations", async () => {
    await withDatabase(async (url) => {
      await applyMigrations(url);
      await applyMigrations(url);
    });
  });

  it('changes nothing if any migration fails, and says why', async () => {
    await withDatabase(async (url) => {
      const { message } = await failure(url, {
        folder: migrations(first, [2, 'alter table missing add column x int']),
      });

      expect(message).toBe('Database migration failed: relation "missing" does not exist (42P01)');
      expect(await rows(url, "select to_regclass('bots')")).toEqual([null]);
    });
  });

  it('applies each migration once when several runs start together', async () => {
    await withDatabase(async (url) => {
      const slow: Migration = [3, 'select pg_sleep(0.2);--> statement-breakpoint\n' + third[1]];
      const folder = migrations(first, second, slow);

      await Promise.all(Array.from({ length: 6 }, () => applyMigrations(url, { folder })));

      expect(await rows(url, 'select name, wins from bots')).toEqual(['hunter', 4]);
    });
  });

  it('changes nothing when an older deployment runs after a newer one', async () => {
    await withDatabase(async (url) => {
      await applyMigrations(url, { folder: migrations(first, second, third) });
      await applyMigrations(url, { folder: migrations(first, second) });

      expect(await rows(url, 'select name, wins from bots')).toEqual(['hunter', 4]);
    });
  });

  const later: Migration = [3, 'create table later ()'];
  const pending: Migration = [4, 'create table pending ()'];

  it.each([
    ['dated before one that was applied', migrations(first, second, later, pending)],
    ['edited after it was applied', migrations([1, 'create table bots ()'], later, pending)],
    ['a copy of an applied one, dated before it', migrations(first, [2, later[1]], later, pending)],
  ])('changes nothing if a migration is %s', async (_problem, folder) => {
    await withDatabase(async (url) => {
      await applyMigrations(url, { folder: migrations(first, later) });

      const { message } = await failure(url, { folder });

      expect(message).toMatch(/^Database migration failed: 1 migration\(s\) would be skipped/);
      expect(await rows(url, "select to_regclass('pending')")).toEqual([null]);
      expect(
        await rows(url, 'select created_at::int from drizzle.__drizzle_migrations order by id'),
      ).toEqual([1, 3]);
    });
  });

  it('applies all of a folder or none of it, whatever ran before', async () => {
    const subsets = Array.from({ length: 8 }, (_, bits) =>
      [1, 2, 3].filter((date) => bits & (1 << (date - 1))),
    );
    const folderOf = (dates: number[]) =>
      migrations(...dates.map((date): Migration => [date, `create table t${date} ()`]));
    const tables = "select tablename::text from pg_tables where schemaname = 'public' order by 1";
    const named = (dates: number[]) => dates.map((date) => `t${date}`);

    await withDatabase(async (url) => {
      // One connection for all of it. Hundreds, one after another, can use up the computer's ports.
      const client = await connect(url);
      try {
        for (const before of subsets) {
          for (const dates of subsets) {
            await client.query('drop schema if exists drizzle cascade');
            await client.query('drop schema public cascade');
            await client.query('create schema public');
            await applyMigrations(url, { folder: folderOf(before) });

            const newest = Math.max(0, ...before);
            const skipped = dates.some((date) => date < newest && !before.includes(date));
            const run = applyMigrations(url, { folder: folderOf(dates) });
            if (skipped) await expect(run).rejects.toThrow('would be skipped');
            else await run;

            const expected = skipped ? before : [...new Set([...before, ...dates])].sort();
            const label = `[${before.join()}] then [${dates.join()}]`;
            expect(await ask(client, tables), label).toEqual(named(expected));
          }
        }
      } finally {
        await client.end();
      }
    });
  }, 60_000);

  it('gives up if another run holds the database for too long', async () => {
    await withDatabase(async (url) => {
      const holder = await connect(url);
      try {
        // The other run goes on for as long as the test has this table.
        await holder.query('create table gate ()');
        await holder.query('begin; lock table gate');
        const folder = migrations([1, 'lock table gate']);
        const slow = applyMigrations(url, { folder, waitForTables: 60_000 });
        // Until the other run has the lock.
        const locks = `select count(*)::int from pg_locks join pg_database d on d.oid = database
          where locktype = 'advisory' and granted and d.datname = current_database()`;
        await expect.poll(() => ask(holder, locks)).toEqual([1]);

        const { message } = await failure(url, { folder: migrations(first), waitForOthers: 50 });

        expect(message).toContain('(55P03)');
        await holder.query('commit');
        await slow;
        expect(await ask(holder, "select to_regclass('bots')")).toEqual([null]);
      } finally {
        await holder.end();
      }
    });
  });

  it('gives up on a table that stays in use', async () => {
    await withDatabase(async (url) => {
      await applyMigrations(url, { folder: migrations(first) });
      const reader = await connect(url);
      try {
        await reader.query('begin');
        await reader.query('select * from bots');

        const { message } = await failure(url, {
          folder: migrations(first, second),
          waitForTables: 50,
        });

        expect(message).toContain('(55P03)');
      } finally {
        await reader.end();
      }
    });
  });

  it('fails if the connection is lost, and the next run can start', async () => {
    await withDatabase(async (url) => {
      const { message } = await failure(url, {
        folder: migrations([1, 'select pg_terminate_backend(pg_backend_pid())']),
      });
      // Either can arrive first: Postgres's reason or the closed connection.
      expect(message).toMatch(/57P01|Connection terminated/);

      await applyMigrations(url, { folder: migrations(first), waitForOthers: 10_000 });
    });
  });

  // Postgres repeats these names in its errors.
  it.each([
    'intruder',
    'dépôt',
    'with space',
    'a"quote',
    "it's",
    '$&',
    '%41',
    '%',
    'user@host:5432/x',
    '名前',
  ])('hides the name %j when Postgres refuses it', async (name) => {
    const asUser = new URL(postgres ?? '');
    asUser.username = encodeURIComponent(name);
    asUser.password = encodeURIComponent(`${name}-password`);
    const asDatabase = new URL(postgres ?? '');
    asDatabase.pathname = `/${encodeURIComponent(name)}`;

    for (const [url, code] of [
      [asUser, '28P01'],
      [asDatabase, '3D000'],
    ] as const) {
      const { message, printed } = await failure(url.href);
      expect(message).toContain(`(${code})`);
      expect(message).toContain('[hidden]');
      if (name.length > 1) expect(printed).not.toContain(name);
      expect(printed).not.toContain('password"');
      expect(printed).not.toContain(url.href);
    }
  });
});

describe('without a database', () => {
  const secrets = ['owner', 's3cret', 'db-host', 'arena-db'];

  it.each([
    '',
    ' ',
    'owner:s3cret@db-host/arena-db',
    'https://owner:s3cret@db-host/arena-db',
    'mysql://owner:s3cret@db-host/arena-db',
    'postgres://owner:s3cret@db-host:99999/arena-db',
    'postgres://owner:s3cret@db host/arena-db',
    'postgres:///arena-db?password=s3cret',
    '"postgres://owner:s3cret@db-host/arena-db"',
    'postgres://',
  ])('refuses the address %j without repeating it', async (url) => {
    const { message, printed } = await failure(url);

    expect(message).toBe('The database address must be a postgres:// URL with a host.');
    for (const secret of secrets) expect(printed).not.toContain(secret);
  });

  it.each([
    // Port 1 is closed, and `.invalid` never resolves.
    ['postgres://owner:s3cret@127.0.0.1:1/arena-db', 'ECONNREFUSED'],
    ['postgresql://owner:s3cret@localhost:1/arena-db?sslmode=require', 'ECONNREFUSED'],
    ['postgres://owner:s3cret@db-host.invalid/arena-db', 'ENOTFOUND'],
    ['postgres://owner:s3cret%zz@db-host.invalid/arena-db', ''],
    ['postgres://owner:s3cret@db-host.invalid/arena-db?sslrootcert=/s3cret/missing', 'ENOENT'],
  ])('hides the address %s when it can not connect', async (url, reason) => {
    const { message, printed } = await failure(url);

    expect(message).toContain(`Database migration failed: ${reason}`);
    for (const secret of [...secrets, '127.0.0.1', '::1']) expect(printed).not.toContain(secret);
  });
});
