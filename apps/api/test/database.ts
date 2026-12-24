import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { localAddress } from '../src/database/localAddress.ts';

/**
 * A local Postgres that tests can create databases in, or undefined if there is none. CI always
 * has one, so tests that need it can't be left out there unnoticed.
 */
export const postgres = readAddress(process.env['DATABASE_URL']);

function readAddress(url: string | undefined): string | undefined {
  if (url) return overIPv4(localAddress(url));
  if (process.env['CI']) throw new Error('DATABASE_URL must be set in CI.');
  return undefined;
}

/**
 * The same address with 127.0.0.1 instead of `localhost`, which would be tried as ::1 first. Often
 * nothing listens there, and on macOS a new connection can then be given the very port it's going
 * to, about once in 16,000 times for a high port such as 55432. It's then connected to itself: it
 * hears only what it says, and hangs.
 */
export function overIPv4(url: string): string {
  const address = new URL(url);
  if (address.hostname === 'localhost') address.hostname = '127.0.0.1';
  return address.href;
}

export async function connect(url: string, applicationName?: string): Promise<Client> {
  const client = new Client({
    connectionString: url,
    application_name: applicationName,
    connectionTimeoutMillis: 10_000,
  });
  await client.connect();
  return client;
}

/** A name that no other database has, now or later. */
export const newDatabaseName = () => `bot_arena_test_${randomUUID().replaceAll('-', '')}`;

/** The address of another database on the same server. */
export function addressOf(name: string): string {
  if (postgres === undefined) throw new Error('Set DATABASE_URL to a local Postgres.');
  const url = new URL(postgres);
  url.pathname = name;
  return url.href;
}

/**
 * Removes the databases of runs that were stopped before they could. A run keeps a connection
 * with its database's name for as long as it needs the database or a copy of it, and loses it
 * however it ends.
 */
async function removeAbandoned(admin: Client): Promise<void> {
  const { rows } = await admin.query<{ name: string }>(
    `select d.datname as name from pg_database d
     where d.datname ~ '^bot_arena_test_[0-9a-f]{32}(_[0-9]+)?$' and not exists
       (select from pg_stat_activity a where a.application_name = substring(d.datname, 1, 47))`,
  );
  for (const { name } of rows) await admin.query(`drop database if exists ${name} with (force)`);
}

type UseDatabase = (url: string) => Promise<void>;

/** Runs `use` with the address of a new copy of a database, and removes the copy. */
export type WithCopy = (use: UseDatabase) => Promise<void>;

/**
 * Creates an empty database, runs `use` with its address, and removes it. `withCopy` makes copies
 * of it, while nobody is connected to it. All of that takes one connection.
 */
export async function withDatabase(
  use: (url: string, withCopy: WithCopy) => Promise<void>,
  name = newDatabaseName(),
): Promise<void> {
  if (postgres === undefined) throw new Error('Set DATABASE_URL to a local Postgres.');
  const admin = await connect(postgres, name);
  const temporary = async (database: string, template: string, run: UseDatabase) => {
    await admin.query(`create database ${database} template ${template}`);
    try {
      await run(addressOf(database));
    } finally {
      await admin.query(`drop database ${database} with (force)`);
    }
  };
  let copies = 0;
  try {
    await removeAbandoned(admin);
    await temporary(name, 'template1', (url) =>
      use(url, (useCopy) => {
        copies += 1;
        return temporary(`${name}_${copies}`, name, useCopy);
      }),
    );
  } finally {
    await admin.end();
  }
}
