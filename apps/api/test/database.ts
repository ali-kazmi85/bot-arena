import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { localAddress } from '../src/database/localAddress.ts';

/**
 * A local Postgres that tests can create databases in, or undefined if there is none. CI always
 * has one, so tests that need it can't be left out there unnoticed.
 */
export const postgres = readAddress(process.env['DATABASE_URL']);

function readAddress(url: string | undefined): string | undefined {
  if (url) return localAddress(url);
  if (process.env['CI']) throw new Error('DATABASE_URL must be set in CI.');
  return undefined;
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
 * with its database's name for as long as it needs the database, and loses it however it ends.
 */
async function removeAbandoned(admin: Client): Promise<void> {
  const { rows } = await admin.query<{ name: string }>(
    `select d.datname as name from pg_database d
     where d.datname ~ '^bot_arena_test_[0-9a-f]{32}$'
       and not exists (select from pg_stat_activity a where a.application_name = d.datname)`,
  );
  for (const { name } of rows) await admin.query(`drop database if exists ${name} with (force)`);
}

/**
 * Creates a database, runs `use` with its address, and removes it. It's empty, or a copy of the
 * database `template`, which nobody may be connected to.
 */
export async function withDatabase(
  use: (url: string) => Promise<void>,
  { name = newDatabaseName(), template = 'template1' } = {},
): Promise<void> {
  if (postgres === undefined) throw new Error('Set DATABASE_URL to a local Postgres.');
  const admin = await connect(postgres, name);
  try {
    await removeAbandoned(admin);
    await admin.query(`create database ${name} template ${template}`);
    try {
      await use(addressOf(name));
    } finally {
      await admin.query(`drop database ${name} with (force)`);
    }
  } finally {
    await admin.end();
  }
}
