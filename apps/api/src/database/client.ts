import { drizzle } from 'drizzle-orm/node-postgres';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { codeOf } from '../errorCode.ts';

/** How long to wait for a connection, in milliseconds. A database that slept needs a moment. */
const CONNECT_TIMEOUT = 5_000;
/** How long `isReachable` takes at most. */
const ANSWER_TIMEOUT = 3_000;
/** How long any other query can take, so that a database that went silent can't hold a request. */
const QUERY_TIMEOUT = 10_000;

export interface Database {
  db: NodePgDatabase;
  /** Whether the database answers, within three seconds. It never throws, but logs the reason. */
  isReachable: () => Promise<boolean>;
  close: () => Promise<void>;
}

/**
 * The API's connections to its database. It opens the first one when something asks for it, so
 * this is safe to call while a module loads. `url` can be a pooler's address.
 */
export function openDatabase(url: string): Database {
  // Each running copy of the API has a pool of its own, so it keeps few connections, and gives
  // them back soon after the last request.
  const pool = new Pool({
    connectionString: url,
    max: 5,
    idleTimeoutMillis: 5_000,
    connectionTimeoutMillis: CONNECT_TIMEOUT,
    query_timeout: QUERY_TIMEOUT,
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
    isReachable: () =>
      (asking ??= ask().finally(() => {
        asking = undefined;
      })),
    close: () => pool.end(),
  };
}
