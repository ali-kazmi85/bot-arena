import { readFileSync } from 'node:fs';
import { Socket } from 'node:net';
import { join, resolve } from 'node:path';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client, DatabaseError } from 'pg';
import { storeBuiltInBots } from './builtInBots.ts';
import { explain, Refusal } from './migrationError.ts';
import { transactionStatement } from './transactionStatement.ts';

/** Any fixed number, as long as nothing else in the database locks the same one. */
const LOCK = 4_202_612;

/** Where Drizzle keeps what was applied. Its own tools read this table too. */
const APPLIED = 'drizzle.__drizzle_migrations';

const FOLDER = resolve(import.meta.dirname, '../../migrations');

interface Options {
  /** A Drizzle migrations folder. */
  folder?: string;
  /** Whether to store the built-in bots too, as `updateDatabase` does. */
  bots?: boolean;
  limits?: Partial<typeof LIMITS>;
}

/** In milliseconds. */
const LIMITS = {
  /** For a connection. Long enough for a database that sleeps when idle to wake up. */
  connect: 30_000,
  /** For another run on the same database to finish. */
  others: 300_000,
  /**
   * For a table that's in use. Requests that need the table queue up behind the change that waits
   * for it, so this is short.
   */
  tables: 10_000,
  /** For one statement. After this, Postgres cancels it. */
  statement: 240_000,
  /**
   * How long Postgres keeps a session that asks for nothing. If this process or the network is
   * gone, that is what gives up the lock, since Postgres may never hear of it. With `statement`,
   * it's less than `others`, so a run that waits for a lost one still gets its turn.
   */
  idle: 30_000,
  /**
   * How much later than Postgres's own limit an answer can come. Without one, the connection has
   * gone silent. It's also the limit for saying goodbye.
   */
  answer: 30_000,
};

interface Migration {
  name: string;
  hash: string;
  date: number;
  statements: string[];
}

function readMigrations(folder: string): Migration[] {
  const journal = JSON.parse(readFileSync(join(folder, 'meta/_journal.json'), 'utf8')) as {
    entries: { tag: string }[];
  };
  // In the journal's order, but without the names.
  return readMigrationFiles({ migrationsFolder: folder }).map((file, index) => ({
    name: `${journal.entries[index]?.tag ?? 'unknown'}.sql`,
    hash: file.hash,
    date: file.folderMillis,
    statements: file.sql,
  }));
}

function parseAddress(url: string): URL {
  const address = URL.parse(url);
  if (address && /^postgres(ql)?:$/.test(address.protocol) && address.hostname) return address;
  // `new URL` would put the whole address, with its password, in the error.
  throw new Error('The database address must be a postgres:// URL with a host.');
}

/** A migration that failed, or all of them if the last step did, which stores them together. */
class MigrationFailure extends Error {
  names: string[];
  constructor(names: string[], cause: unknown) {
    super('A migration failed', { cause });
    this.names = names;
  }
}

async function run(
  client: Client,
  socket: Socket,
  folder: string,
  bots: boolean,
  limits: typeof LIMITS,
): Promise<void> {
  const set = (name: string, ms: number) =>
    client.query('select set_config($1, $2, false)', [name, String(ms)]);

  // From here on, a socket without any traffic for this long is closed, and its query fails.
  socket.setTimeout(limits.others + limits.answer);
  await set('idle_session_timeout', limits.idle);
  await set('idle_in_transaction_session_timeout', limits.idle);
  await set('lock_timeout', limits.others);
  // Held until the connection closes, however this process ends.
  await client.query('select pg_advisory_lock($1)', [LOCK]);
  await set('lock_timeout', limits.tables);
  // Only now, because waiting for another run is a statement too.
  await set('statement_timeout', limits.statement);
  socket.setTimeout(limits.statement + limits.answer);

  await apply(client, await findNew(client, readMigrations(folder)));
  if (bots) await storeBuiltInBots(drizzle(client));
}

/**
 * The migrations to apply. Throws if one can't be, or if one that was applied has changed.
 *
 * As in Drizzle, only those dated after the newest one applied are new. Any other would be
 * skipped, even if it never ran or was edited since.
 */
async function findNew(client: Client, migrations: Migration[]): Promise<Migration[]> {
  const { rows: found } = await client.query<{ exists: boolean }>(
    'select to_regclass($1) is not null as exists',
    [APPLIED],
  );
  const { rows } = found[0]?.exists
    ? await client.query<{ hash: string; date: string }>(
        `select hash, created_at as date from ${APPLIED}`,
      )
    : { rows: [] };

  const keyOf = ({ hash, date }: { hash: string; date: string | number }) => `${date} ${hash}`;
  // Those that ran and aren't in the journal, once the loop is done.
  const missing = [...rows];
  const others = migrations.filter((migration) => {
    const index = missing.findIndex((row) => keyOf(row) === keyOf(migration));
    if (index !== -1) missing.splice(index, 1);
    return index === -1;
  });
  const newest = Math.max(...rows.map(({ date }) => Number(date)));
  const skipped = others.filter(({ date }) => !(date > newest));
  if (skipped.length > 0) {
    throw new Refusal(
      `${skipped.length} migration(s) would be skipped, so none were applied. Either they are dated before one that already ran, or they were edited afterwards: ${listed(skipped)}.`,
    );
  }

  // Two migrations can have the same content. It's one that was applied, with another date, only if
  // the one that was applied is no longer in the journal.
  const redated = others.filter(({ hash }) => missing.some((row) => row.hash === hash));
  if (redated.length > 0) {
    throw new Refusal(
      `${redated.length} migration(s) already ran with another date, so none were applied: ${listed(redated)}.`,
    );
  }

  for (const { name, statements } of others) {
    const own = statements.map(transactionStatement).find((statement) => statement);
    if (own) {
      throw new Refusal(
        `${name} has a transaction statement of its own (${own}), so none were applied. All new migrations run in one transaction.`,
      );
    }
  }
  return others;
}

const listed = (migrations: Migration[]) => migrations.map(({ name }) => name).join(', ');

/**
 * Applies all of `migrations` or none, and records them exactly as Drizzle's `migrate` does. That
 * one doesn't say which migration failed. After an error, closing the connection undoes everything.
 */
async function apply(client: Client, migrations: Migration[]): Promise<void> {
  if (migrations.length === 0) return;
  await client.query('begin');
  await client.query('create schema if not exists drizzle');
  await client.query(
    `create table if not exists ${APPLIED} (id serial primary key, hash text not null, created_at bigint)`,
  );
  for (const { name, statements, hash, date } of migrations) {
    try {
      for (const statement of statements) await client.query(statement);
      await client.query(`insert into ${APPLIED} (hash, created_at) values ($1, $2)`, [hash, date]);
    } catch (error) {
      throw new MigrationFailure([name], error);
    }
  }
  try {
    await client.query('commit');
  } catch (error) {
    // Some constraints are only checked here, and Postgres doesn't say whose change broke them.
    throw new MigrationFailure(
      migrations.map(({ name }) => name),
      error,
    );
  }
}

/**
 * Brings a Postgres database up to date. All new migrations apply, or none do. Runs on the same
 * database take turns, so `url` must be a direct connection: a pooler that shares connections
 * between transactions can't hold the lock.
 *
 * If the database stops answering, this fails after a while, and Postgres gives up the lock by
 * itself. Its errors never include any part of `url`.
 */
export async function applyMigrations(
  url: string,
  { folder = FOLDER, bots = false, limits: changed }: Options = {},
): Promise<void> {
  const address = parseAddress(url);
  const limits = { ...LIMITS, ...changed };
  const socket = new Socket();
  socket.on('timeout', () => {
    socket.destroy(new Refusal('the database stopped answering'));
  });
  let client: Client | undefined;
  let lost: Error | undefined;
  let connected = false;
  try {
    client = new Client({
      connectionString: url,
      connectionTimeoutMillis: limits.connect,
      stream: () => socket,
      // Notices most lost connections sooner, and keeps one that waits for its turn from being
      // dropped on the way because it's quiet.
      keepAlive: true,
      keepAliveInitialDelayMillis: 30_000,
    });
    // A lost connection also rejects the query. Without a listener it would end the process
    // first, printing the client.
    client.on('error', (error) => {
      lost ??= error;
    });
    await client.connect();
    connected = true;
    await run(client, socket, folder, bots, limits);
  } catch (error) {
    const failed = error instanceof MigrationFailure ? error : undefined;
    const cause = failed ? failed.cause : error;
    // After a lost connection, what follows fails as well, with an error that doesn't say why.
    const reason = cause instanceof DatabaseError ? cause : (lost ?? cause);
    const where = failed ? `${failed.names.join(', ')}: ` : '';
    // No `cause`: Node would print it, and it can have the address.
    // eslint-disable-next-line preserve-caught-error
    throw new Error(`Database migration failed: ${where}${explain(reason, address, client)}`);
  } finally {
    // A silent connection can't hold this up either. By now, everything is stored or undone.
    socket.setTimeout(limits.answer);
    if (connected) await client?.end().catch(() => undefined);
    socket.destroy();
  }
}

/** Gives a database everything this release needs: the tables, and the built-in bots as players. */
export const updateDatabase = (url: string) => applyMigrations(url, { bots: true });
