import { drizzle } from 'drizzle-orm/node-postgres';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import type { PoolClient, QueryConfig } from 'pg';
import { codeOf } from '../errorCode.ts';
import { limitedClient } from './limitedClient.ts';

/**
 * How many connections one copy of the API has at most. It protects the database, which all copies
 * share, so it holds for what Postgres sees, and not just for what the pool counts.
 */
const MAX_CONNECTIONS = 5;
/** How long to wait for a connection, in milliseconds. A database that slept needs a moment. */
const CONNECT_TIMEOUT = 5_000;
/** How long `isReachable` takes at most. */
const ANSWER_TIMEOUT = 3_000;
/** How long any other query can take, so that a database that went silent can't hold a request. */
const QUERY_TIMEOUT = 10_000;
/** How long a connection can take to close. After that, nothing can be known of it. */
const CLOSE_TIMEOUT = 1_000;
/** How long undoing a failed transaction can take, on top of that. */
const ROLLBACK_TIMEOUT = 1_000;

/** Without Drizzle's own `transaction`, which isn't safe here: use the one of `Database`. */
type Db = Omit<NodePgDatabase, 'transaction'>;

export interface Database {
  /**
   * A query that gets no answer for ten seconds fails, and the database is asked to cancel it. It
   * may have carried it out by then. So after such an error, nobody knows whether a write happened.
   */
  db: Db;
  /**
   * Runs queries that count together or not at all. Use only `tx` in there, and wait for each
   * query. If a query fails or takes too long, everything is undone, even if `run` catches the
   * error. Once `run` has ended, `tx` refuses to do more. If the last step, the commit, gets no
   * answer, the outcome is as unknown as for a single write.
   *
   * If this copy of the API goes silent in the middle, Postgres undoes the transaction after as
   * long as a query can take, so that its locks don't stay.
   */
  transaction: <T>(run: (tx: Db) => Promise<T>) => Promise<T>;
  /** Whether the database answers, within three seconds. It never throws, but logs the reason. */
  isReachable: () => Promise<boolean>;
  close: () => Promise<void>;
}

/**
 * The API's connections to its database. It opens the first one when something asks for it, so
 * this is safe to call while a module loads. `url` can be a pooler's address.
 */
export function openDatabase(
  url: string,
  { queryTimeout = QUERY_TIMEOUT, closeTimeout = CLOSE_TIMEOUT } = {},
): Database {
  // Each running copy of the API has a pool of its own, so it keeps few connections, and gives
  // them back soon after the last request.
  const pool = new Pool({
    connectionString: url,
    max: MAX_CONNECTIONS,
    Client: limitedClient(MAX_CONNECTIONS, closeTimeout),
    idleTimeoutMillis: 5_000,
    connectionTimeoutMillis: CONNECT_TIMEOUT,
    query_timeout: queryTimeout,
  });
  // The pool drops a connection that breaks while nobody uses it, and opens another when needed.
  // Without a listener, that would end the process.
  pool.on('error', (error) => {
    console.error(`Database: lost an idle connection (${codeOf(error, 'no answer')}).`);
  });

  // The same for one that breaks while a transaction holds it, between two queries. The pool doesn't
  // listen then. The transaction's next query fails, so its request notices.
  pool.on('connect', (client) => {
    client.on('error', () => undefined);
  });

  // `pg` stops waiting for a query that takes too long, but the query goes on, and keeps its
  // connection busy until that is closed. Drizzle's `transaction` gives such a connection back to the pool, where the
  // open transaction would swallow the next request's writes, or never gives it back at all.
  async function transaction<T>(run: (tx: Db) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    const guard = guardQueries(client);
    let broken = false;
    try {
      await client.query(
        `begin; set local idle_in_transaction_session_timeout = ${String(queryTimeout)}`,
      );
      const result = await run(drizzle(guard.client));
      guard.end();
      if (guard.failure) throw new Error(FAILED, { cause: guard.failure.error });
      // Postgres answers `ROLLBACK`, and no error, if a query failed that `run` didn't wait for.
      const { command } = await client.query('commit');
      if (command !== 'COMMIT') throw new Error(FAILED);
      return result;
    } catch (error) {
      guard.end();
      // Only a connection that still answers can be used again. Closing it also undoes everything.
      const rollback = { text: 'rollback', query_timeout: ROLLBACK_TIMEOUT };
      broken = await client.query(rollback).then(
        () => false,
        () => true,
      );
      throw error;
    } finally {
      client.release(broken);
    }
  }

  async function ask(): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    const tooLate = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(new Error());
      }, ANSWER_TIMEOUT);
    });
    try {
      // `query_timeout` also drops a connection that no longer answers.
      const query = { text: 'select 1', query_timeout: ANSWER_TIMEOUT };
      await Promise.race([pool.query(query), tooLate]);
      return true;
    } catch (error) {
      console.error(`Database: unreachable (${codeOf(error, 'no answer')}).`);
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  // Requests that come together share one answer, so they can't use up the connections.
  let asking: Promise<boolean> | undefined;
  return {
    db: drizzle(pool),
    transaction,
    isReachable: () =>
      (asking ??= ask().finally(() => {
        asking = undefined;
      })),
    close: () => pool.end(),
  };
}

const FAILED = 'A query of the transaction failed';

/**
 * The connection for a transaction's own queries. It remembers the first one that failed, because
 * Postgres doesn't know of one that we gave up on, and would commit. After `end` it refuses all,
 * because they would run on their own, or in the next transaction of this connection.
 */
function guardQueries(client: PoolClient) {
  let ended = false;
  let failure: { error: unknown } | undefined;
  const query = async (config: QueryConfig, values?: unknown[]) => {
    if (ended) throw new Error('This transaction has already ended');
    try {
      return await client.query(config, values);
    } catch (error) {
      failure ??= { error };
      throw error;
    }
  };
  return {
    client: new Proxy(client, {
      get: (target, key) => (key === 'query' ? query : (Reflect.get(target, key) as unknown)),
    }),
    end: () => {
      ended = true;
    },
    get failure() {
      return failure;
    },
  };
}
