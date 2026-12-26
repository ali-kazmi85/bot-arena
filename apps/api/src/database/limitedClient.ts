import { connect } from 'node:net';
import { Client } from 'pg';
import type { ClientBase, ClientConfig } from 'pg';
import { createLimit } from '../ranking/limit.ts';

/** The two ways in which a pool calls these, and what `pg` has but its types leave out. */
interface PooledClient extends Omit<Client, 'connect' | 'end'> {
  connect(callback: (error?: unknown) => void): void;
  end(callback: () => void): void;
  /** The query that Postgres still works on, also if we gave up on it. */
  _getActiveQuery(): unknown;
  /** What Postgres wants to see before it cancels this connection's query. */
  processID: number;
  secretKey: number;
}
const PgClient = Client as unknown as new (config?: ClientConfig) => PooledClient;

/**
 * Connections for a pool, of which Postgres never has more than `max` at once. A pool's own `max`
 * isn't enough: it stops counting a connection as soon as it starts to close it. Until Postgres has
 * noticed, it has that one and its replacement. It doesn't notice at all while it works on a query,
 * so one that waits for a lock would stay, and so would the next ones.
 *
 * So a new connection waits here until an old one is gone, and Postgres is asked to cancel a query
 * that we gave up on. If it can't be reached, there's no telling, and the wait ends after
 * `closeTimeout` milliseconds.
 */
export function limitedClient(max: number, closeTimeout: number): new () => ClientBase {
  const { first: whenThereIsRoom } = createLimit(max);

  class LimitedClient extends PgClient {
    #isGone = false;

    override connect(callback: (error?: unknown) => void) {
      whenThereIsRoom(async () => {
        const gone = new Promise<void>((resolve) => {
          this.once('end', () => {
            this.#isGone = true;
            resolve();
          });
        });
        super.connect((error) => {
          callback(error);
          // The pool forgets a connection that failed to open, and neither it nor `pg` closes it.
          if (error) this.end(() => undefined);
        });
        await gone;
      }).catch((error: unknown) => {
        // `pg` still ends the attempt after a while. If nothing listened, that would end the process.
        this.connection.stream.on('error', () => undefined);
        callback(error);
      });
    }

    override end(callback: () => void) {
      if (this.#isGone) {
        callback();
        return;
      }
      const sayGoodbye = () => {
        super.end(() => undefined);
      };
      const timer = setTimeout(() => {
        sayGoodbye();
        this.connection.stream.destroy();
      }, closeTimeout);
      this.once('end', () => {
        clearTimeout(timer);
        callback();
      });
      // `pg` would only hang up on Postgres in the middle of a query.
      if (this._getActiveQuery()) {
        this.once('drain', sayGoodbye);
        cancelQuery(this, closeTimeout);
      } else sayGoodbye();
    }
  }
  return LimitedClient as unknown as new () => ClientBase;
}

/** Asks Postgres to cancel what a connection is doing. That takes a connection of its own, which doesn't count. */
function cancelQuery({ host, port, processID, secretKey }: PooledClient, timeout: number) {
  const CANCEL_REQUEST = 80_877_102;
  const request = Buffer.alloc(16);
  [request.length, CANCEL_REQUEST, processID, secretKey].forEach((value, index) => {
    request.writeInt32BE(value, index * 4);
  });
  const socket = connect({ host, port });
  // If this fails, the connection is given up on in the end.
  socket.on('error', () => undefined);
  // Postgres hangs up once it has read it.
  socket.setTimeout(timeout, () => socket.destroy());
  socket.write(request);
}
