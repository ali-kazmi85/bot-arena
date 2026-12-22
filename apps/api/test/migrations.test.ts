import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inspect } from 'node:util';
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

async function rows(url: string, query: string): Promise<unknown[]> {
  const client = await connect(url);
  try {
    return (await client.query<unknown[]>({ text: query, rowMode: 'array' })).rows.flat();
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

  it.each([
    ['dated before one that was applied', migrations(first, second, third)],
    ['edited after it was applied', migrations([1, 'create table bots (id int)'], third)],
  ])('fails on a migration that was %s', async (_problem, folder) => {
    await withDatabase(async (url) => {
      await applyMigrations(url, {
        folder: migrations(first, [
          3,
          third[1].replace('wins =', 'name =').replace('wins + 1', "'x'"),
        ]),
      });

      const { message } = await failure(url, { folder });

      expect(message).toMatch(/^Database migration failed: \d migration\(s\) were not applied\./);
    });
  });

  it('gives up if another run holds the database for too long', async () => {
    await withDatabase(async (url) => {
      const slow = applyMigrations(url, { folder: migrations([1, 'select pg_sleep(1.5)']) });
      // Until the other run has the lock.
      const locks = "select count(*)::int from pg_locks where locktype = 'advisory' and granted";
      await expect.poll(() => rows(url, locks)).toEqual([1]);

      const { message } = await failure(url, { folder: migrations(first), waitForOthers: 50 });

      expect(message).toContain('(55P03)');
      await slow;
      expect(await rows(url, "select to_regclass('bots')")).toEqual([null]);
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

      await applyMigrations(url, { folder: migrations(first), waitForOthers: 1_000 });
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
