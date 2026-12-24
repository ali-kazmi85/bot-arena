import { resolve } from 'node:path';
import { DrizzleQueryError } from 'drizzle-orm/errors';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client, DatabaseError } from 'pg';
import { storeBuiltInBots } from './builtInBots.ts';

/** Any fixed number, as long as nothing else in the database locks the same one. */
const LOCK = 4_202_612;

const FOLDER = resolve(import.meta.dirname, '../../migrations');

interface Options {
  /** A Drizzle migrations folder. */
  folder?: string;
  /** How long to wait for another run on the same database, in milliseconds. */
  waitForOthers?: number;
  /**
   * How long a change can wait for a table that's in use, in milliseconds. Requests that need the
   * table queue up behind it, so this is short.
   */
  waitForTables?: number;
  /** Whether to store the built-in bots too, as `updateDatabase` does. */
  bots?: boolean;
}

/** What went wrong, without any part of the database's address. */
function explain(error: unknown, address: URL): string {
  const cause = error instanceof DrizzleQueryError ? error.cause : error;
  if (!(cause instanceof Error)) return 'unknown error';
  // A network error's message can have the server's IP address, which isn't in the URL.
  if (!(cause instanceof DatabaseError) && 'code' in cause) return String(cause.code);

  const { href, host, hostname, username, password, pathname, searchParams } = address;
  const parts = [href, host, hostname, username, password, pathname.slice(1)];
  const secrets = [...parts, ...parts.map(decode), ...searchParams.values()]
    .filter((part) => part !== '')
    .sort((a, b) => b.length - a.length);
  const message = secrets.reduce((text, part) => text.replaceAll(part, '[hidden]'), cause.message);
  return cause instanceof DatabaseError ? `${message} (${cause.code ?? 'no code'})` : message;
}

function decode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

function parseAddress(url: string): URL {
  const address = URL.parse(url);
  if (address && /^postgres(ql)?:$/.test(address.protocol) && address.hostname) return address;
  // `new URL` would put the whole address, with its password, in the error.
  throw new Error('The database address must be a postgres:// URL with a host.');
}

async function run(
  client: Client,
  { folder, waitForOthers, waitForTables, bots }: Required<Options>,
): Promise<void> {
  await client.connect();
  const setLockTimeout = (ms: number) =>
    client.query("select set_config('lock_timeout', $1, false)", [String(ms)]);

  await setLockTimeout(waitForOthers);
  // Held until the connection closes, however this process ends.
  await client.query('select pg_advisory_lock($1)', [LOCK]);
  await setLockTimeout(waitForTables);
  await refuseSkipped(client, folder);
  await migrate(drizzle(client), { migrationsFolder: folder });
  if (bots) await storeBuiltInBots(drizzle(client));
}

/**
 * Throws if Drizzle would skip a migration. It only looks at dates: anything dated at or before
 * the newest one applied is taken to be done, even if it's new or was edited since.
 */
async function refuseSkipped(client: Client, folder: string): Promise<void> {
  const table = 'drizzle.__drizzle_migrations';
  const { rows: found } = await client.query<{ exists: boolean }>(
    'select to_regclass($1) is not null as exists',
    [table],
  );
  if (!found[0]?.exists) return;

  const { rows } = await client.query<{ hash: string; date: string }>(
    `select hash, created_at as date from ${table}`,
  );
  const applied = new Set(rows.map(({ hash, date }) => `${date} ${hash}`));
  const newest = Math.max(...rows.map(({ date }) => Number(date)));
  const skipped = readMigrationFiles({ migrationsFolder: folder }).filter(
    ({ hash, folderMillis }) => folderMillis <= newest && !applied.has(`${folderMillis} ${hash}`),
  );
  if (skipped.length > 0) {
    throw new Error(
      `${skipped.length} migration(s) would be skipped, so none were applied. Either they are dated before one that already ran, or they were edited afterwards.`,
    );
  }
}

/**
 * Brings a Postgres database up to date. All new migrations apply, or none do. Runs on the same
 * database take turns, so `url` must be a direct connection: a pooler that shares connections
 * between transactions can't hold the lock.
 *
 * Its errors never include any part of `url`.
 */
export async function applyMigrations(
  url: string,
  { folder = FOLDER, waitForOthers = 300_000, waitForTables = 10_000, bots = false }: Options = {},
): Promise<void> {
  const address = parseAddress(url);
  let client: Client | undefined;
  try {
    // Long enough for a database that sleeps when idle to wake up.
    client = new Client({ connectionString: url, connectionTimeoutMillis: 30_000 });
    // A lost connection also rejects the query. Without a listener it would end the process
    // first, printing the client.
    client.on('error', () => undefined);
    await run(client, { folder, waitForOthers, waitForTables, bots });
  } catch (error) {
    // No `cause`: Node would print it, and it can have the address.
    // eslint-disable-next-line preserve-caught-error
    throw new Error(`Database migration failed: ${explain(error, address)}`);
  } finally {
    await client?.end().catch(() => undefined);
  }
}

/** Gives a database everything this release needs: the tables, and the built-in bots as players. */
export const updateDatabase = (url: string) => applyMigrations(url, { bots: true });
