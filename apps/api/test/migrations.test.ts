import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inspect } from 'node:util';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type { Client } from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import { storeBuiltInBots } from '../src/database/builtInBots.ts';
import { applyMigrations, updateDatabase } from '../src/database/migrations.ts';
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

      expect(message).toBe(
        'Database migration failed: 0001_2.sql: relation "missing" does not exist (42P01)',
      );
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

  const recorded = 'select hash, created_at from drizzle.__drizzle_migrations order by id';

  it('accepts a database that Drizzle itself brought up to date, and leaves it as it is', async () => {
    await withDatabase(async (url) => {
      const client = await connect(url);
      try {
        // What `updateDatabase` did for the first deployment.
        await migrate(drizzle(client), {
          migrationsFolder: join(import.meta.dirname, '../migrations'),
        });
        await storeBuiltInBots(drizzle(client));
        await client.query("insert into players (google_subject, name) values ('1', 'nightshift')");
        const everything = async () => [
          await ask(client, 'select m::text from drizzle.__drizzle_migrations m order by id'),
          await ask(client, 'select p::text from players p order by id'),
          await ask(client, 'select v::text from versions v order by id'),
          await ask(
            client,
            'select oid::int, relname::text, relfilenode::int from pg_class order by 1',
          ),
        ];
        const before = await everything();
        expect(before[0]?.length).toBeGreaterThanOrEqual(5);

        await updateDatabase(url);
        await updateDatabase(url);

        expect(await everything()).toEqual(before);
      } finally {
        await client.end();
      }
    });
  });

  it('records migrations as Drizzle does, so each accepts what the other applied', async () => {
    const folder = migrations(first, second);
    const columns = `select column_name::text, data_type::text, is_nullable::text, column_default::text
      from information_schema.columns where table_schema = 'drizzle' order by ordinal_position`;
    const results: unknown[][] = [];
    for (const byDrizzle of [true, false]) {
      await withDatabase(async (url) => {
        const client = await connect(url);
        try {
          if (byDrizzle) await migrate(drizzle(client), { migrationsFolder: folder });
          else await applyMigrations(url, { folder });
          results.push([await ask(client, recorded), await ask(client, columns)]);

          const more = migrations(first, second, third);
          if (byDrizzle) await applyMigrations(url, { folder: more });
          else await migrate(drizzle(client), { migrationsFolder: more });
          expect(await ask(client, 'select name, wins from bots')).toEqual(['hunter', 4]);
        } finally {
          await client.end();
        }
      });
    }
    expect(results[1]).toEqual(results[0]);
  });

  it('refuses a migration that already ran with another date, and applies nothing', async () => {
    await withDatabase(async (url) => {
      await applyMigrations(url, { folder: migrations(first, second, third) });
      const before = await rows(url, recorded);

      const { message } = await failure(url, {
        folder: migrations(first, second, [4, third[1]], [5, 'create table pending ()']),
      });

      expect(message).toBe(
        'Database migration failed: 1 migration(s) already ran with another date, so none were applied: 0002_4.sql.',
      );
      expect(await rows(url, 'select wins from bots')).toEqual([4]);
      expect(await rows(url, "select to_regclass('pending')")).toEqual([null]);
      expect(await rows(url, recorded)).toEqual(before);
    });
  });

  it.each([
    ['the same content as one that ran', [first, second, third, [4, third[1]]], 5],
    ['content that has nothing to do with one that is gone', [first, second, [4, third[1]]], 4],
  ] as [string, Migration[], number][])('applies a new migration with %s', async (_, all, wins) => {
    await withDatabase(async (url) => {
      const before = all.slice(0, -1);
      // Without its content, a migration that was taken back tells nothing about the new one.
      const gone: Migration = [3, 'select 1'];
      await applyMigrations(url, {
        folder: migrations(...(before.length > 2 ? before : [...before, gone])),
      });
      await applyMigrations(url, { folder: migrations(...all) });

      expect(await rows(url, 'select wins from bots')).toEqual([wins]);
    });
  });

  it('refuses every change of a date, whichever migration has it', async () => {
    const old: Migration[] = [
      [10, 'create table bots (wins int)'],
      [20, 'insert into bots values (0)'],
      [30, 'update bots set wins = wins + 1'],
      [40, 'update bots set wins = wins + 1'],
    ];
    await withDatabase(async (url) => {
      await applyMigrations(url, { folder: migrations(...old) });
      for (const [index, [when, sql]] of old.entries()) {
        for (const date of [0, 9, 10, 11, 20, 25, 30, 35, 40, 41, 1_000].filter(
          (d) => d !== when,
        )) {
          const changed = old.with(index, [date, sql]);
          const { message } = await failure(url, { folder: migrations(...changed) });
          expect(message, `${when} to ${date}`).toMatch(
            /would be skipped|already ran with another/,
          );
          // Of two with the same content and date, it can be either.
          if (!old.some(([other]) => other === date))
            expect(message).toContain(`${String(index).padStart(4, '0')}_${date}.sql`);
        }
      }
      expect(await rows(url, 'select wins from bots')).toEqual([2]);
      await applyMigrations(url, { folder: migrations(...old) });
    });
  });

  it('refuses a transaction statement in any new migration before it applies one', async () => {
    await withDatabase(async (url) => {
      const { message } = await failure(url, {
        folder: migrations(first, [
          2,
          'select 1;--> statement-breakpoint\ncreate table a (); COMMIT;',
        ]),
      });

      expect(message).toBe(
        'Database migration failed: 0001_2.sql has a transaction statement of its own (commit), so none were applied. All new migrations run in one transaction.',
      );
      expect(
        await rows(url, "select to_regclass('bots'), to_regclass('drizzle.__drizzle_migrations')"),
      ).toEqual([null, null]);
    });
  });

  it('applies functions with a begin and an end, and empty parts', async () => {
    await withDatabase(async (url) => {
      const folder = migrations(first, [
        2,
        `create function f() returns int language plpgsql as $$ begin return 1; end; $$;
create function g() returns int begin atomic select 1; select 2; end;--> statement-breakpoint
-- commit;
--> statement-breakpoint
`,
      ]);
      await applyMigrations(url, { folder });
      expect(await rows(url, 'select f(), g()')).toEqual([1, 2]);
    });
  });

  it.each([
    'do $$ begin commit; end $$',
    'create procedure p() language plpgsql as $$ begin commit; end $$; call p()',
  ])('undoes everything if a transaction statement is hidden, as in %s', async (sql) => {
    await withDatabase(async (url) => {
      const { message } = await failure(url, { folder: migrations(first, [2, sql]) });
      expect(message).toMatch(/0001_2\.sql: .*\(2D000\)$/);
      expect(await rows(url, "select to_regclass('bots')")).toEqual([null]);
    });
  });

  it('names each file that can be the reason if only the last step fails', async () => {
    await withDatabase(async (url) => {
      const { message } = await failure(url, {
        folder: migrations(
          [
            1,
            'create table a (id int primary key, b int references a deferrable initially deferred)',
          ],
          [2, 'insert into a values (1, 2)'],
        ),
      });
      expect(message).toMatch(/failed: 0000_1\.sql, 0001_2\.sql: .*\(23503\)$/);
      expect(await rows(url, "select to_regclass('a')")).toEqual([null]);
    });
  });

  it('cancels a statement that takes too long, and names its file', async () => {
    await withDatabase(async (url) => {
      const { message } = await failure(url, {
        folder: migrations(first, [2, 'select pg_sleep(50)']),
        limits: { statement: 500 },
      });
      expect(message).toMatch(/failed: 0001_2\.sql: .*\(57014\)$/);
    });
  });

  it('gives up if another run holds the database for too long', async () => {
    await withDatabase(async (url) => {
      const holder = await connect(url);
      try {
        // The other run goes on for as long as the test has this table.
        await holder.query('create table gate ()');
        await holder.query('begin; lock table gate');
        const folder = migrations([1, 'lock table gate']);
        const slow = applyMigrations(url, { folder, limits: { tables: 60_000 } });
        // Until the other run has the lock.
        const locks = `select count(*)::int from pg_locks join pg_database d on d.oid = database
          where locktype = 'advisory' and granted and d.datname = current_database()`;
        await expect.poll(() => ask(holder, locks)).toEqual([1]);

        const { message } = await failure(url, {
          folder: migrations(first),
          limits: { others: 50 },
        });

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
          limits: { tables: 50 },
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

      await applyMigrations(url, { folder: migrations(first), limits: { others: 10_000 } });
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

  // Postgres keeps 63 bytes, which can end in the middle of a letter.
  it.each(
    ['x', 'é', '名', '😀', 'é%zz'].flatMap((letter) =>
      ['', 'a', 'ab', 'abc'].map((start) => start + letter.repeat(70)),
    ),
  )('hides the long name %s', async (name) => {
    for (const part of ['username', 'pathname'] as const) {
      const url = new URL(postgres ?? '');
      // With a `%` that isn't a code, `pg` reads the address in its own way.
      const encoded = encodeURIComponent(name).replaceAll('%25', '%');
      url[part] = part === 'pathname' ? `/${encoded}` : encoded;
      const { printed } = await failure(url.href);
      const message = /Database migration failed: (.*)/.exec(printed)?.[1] ?? '';
      expect(message).toMatch(/\(28P01\)|\(3D000\)/);
      expect(message).toMatch(/"\[hidden\]"/);
      expect(message).not.toContain(name.slice(0, 8));
    }
  });

  it('hides a long user name in the error of a migration, but not the name of its file', async () => {
    const user = `postgres_${'0001_2'.repeat(12)}`;
    await withDatabase(async (url) => {
      const admin = await connect(url);
      try {
        await admin.query(`create role "${user}" login superuser password 'local'`);
        const address = new URL(url);
        address.username = user;
        const { message, printed } = await failure(address.href, {
          folder: migrations(first, [2, `do $$ begin raise 'as %', current_user; end $$`]),
        });
        expect(message).toBe('Database migration failed: 0001_2.sql: as [hidden] (P0001)');
        expect(printed).not.toContain('postgres_');
      } finally {
        await admin.query(`drop role if exists "${user}"`);
        await admin.end();
      }
    });
  });

  it('hides a name that pg reads in its own way', async () => {
    const url = new URL(postgres ?? '');
    url.pathname = '/%C3%A9t%C3%A9%2Farena';
    const { message } = await failure(url.href);
    expect(message).toBe('Database migration failed: database "[hidden]" does not exist (3D000)');
  });

  it('hides what the server repeats of the options in the address', async () => {
    const url = new URL(postgres ?? '');
    url.searchParams.set('options', '-c s3cret.name=1 -c secret_name=1');
    const { message } = await failure(url.href);
    expect(message).toContain('[hidden]');
    expect(message).not.toContain('secret_name');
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
    ['postgres://owner:s3cret@db-host.invalid/arena-db?sslnegotiation=s3cret', 'Invalid'],
    [`postgres://owner${'r'.repeat(80)}:s3cret@db-host.invalid/arena-db?port=s3cret`, 'ERR_'],
  ])('hides the address %s when it can not connect', async (url, reason) => {
    const { message, printed } = await failure(url);

    expect(message).toContain(`Database migration failed: ${reason}`);
    for (const secret of [...secrets, '127.0.0.1', '::1']) expect(printed).not.toContain(secret);
  });
});
