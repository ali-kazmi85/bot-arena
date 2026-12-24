import { once } from 'node:events';
import { connect as connectSocket, createServer } from 'node:net';
import type { AddressInfo, Socket } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { Client } from 'pg';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockInstance } from 'vitest';
import { openDatabase } from '../src/database/client.ts';
import type { Database } from '../src/database/client.ts';
import { connect, postgres, withDatabase } from './database.ts';

let log: MockInstance<typeof console.error>;
const logged = () => log.mock.calls.flat().join('\n');
const opened: Database[] = [];

const open = (url: string) => {
  const database = openDatabase(url);
  opened.push(database);
  return database;
};

beforeEach(() => {
  log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(async () => {
  await Promise.all(opened.splice(0).map((database) => database.close()));
  log.mockRestore();
});

/** Stands between the API and Postgres, so that a test can take the database away. */
class Network {
  silent = false;
  readonly #sockets = new Set<Socket>();
  readonly #server = createServer((socket) => {
    const target = new URL(postgres ?? 'postgres://localhost');
    const other = connectSocket(Number(target.port || 5432), '127.0.0.1');
    for (const [from, to] of [
      [socket, other],
      [other, socket],
    ] as const) {
      this.#sockets.add(from);
      from.on('data', (data) => {
        if (!this.silent) to.write(data);
      });
      from.on('error', () => undefined);
      from.on('close', () => {
        this.#sockets.delete(from);
        to.destroy();
      });
    }
  });
  #port = 0;

  async up() {
    await once(this.#server.listen(this.#port, '127.0.0.1'), 'listening');
    this.#port = (this.#server.address() as AddressInfo).port;
  }

  async down() {
    const closed = once(this.#server.close(), 'close');
    for (const socket of this.#sockets) socket.destroy();
    await closed;
  }

  /** The address of a database, through here. */
  to(url: string): string {
    const address = new URL(url);
    address.host = `127.0.0.1:${this.#port}`;
    return address.href;
  }
}

describe('an address that can not work', () => {
  const secrets = /s3cret|owner|arena-db|db-host|127\.0\.0\.1|::1|localhost/;

  it.each([
    ['postgres://owner:s3cret@127.0.0.1:1/arena-db', 'ECONNREFUSED'],
    ['postgres://owner:s3cret@localhost:1/arena-db', 'ECONNREFUSED'],
    ['postgres://owner:s3cret@db-host.invalid/arena-db', 'ENOTFOUND'],
    ['postgres://owner:s3cret@db-host:99999/arena-db', 'ERR_INVALID_URL'],
    ['postgres://owner:s3cret%zz@db-host.invalid/arena-db', ''],
    ['postgres://owner:s3cret@db-host.invalid/arena-db?sslrootcert=/s3cret', 'ENOENT'],
    ['"postgres://owner:s3cret@db-host.invalid/arena-db"', ''],
    ['owner s3cret', ''],
  ])('%s is unreachable, and the log says only why', async (url, reason) => {
    expect(await open(url).isReachable()).toBe(false);

    expect(logged()).toMatch(/^Database: unreachable \([\w ]+\)\.$/);
    expect(logged()).toContain(reason);
    expect(logged()).not.toMatch(secrets);
  });

  it('is given up on after three seconds if nothing answers', async () => {
    const sockets: Socket[] = [];
    const server = createServer((socket) => {
      socket.on('error', () => undefined);
      sockets.push(socket);
    });
    await once(server.listen(0, '127.0.0.1'), 'listening');
    const { port } = server.address() as AddressInfo;
    try {
      const database = open(`postgres://owner:s3cret@127.0.0.1:${port}/arena-db`);
      const start = performance.now();
      const answers = await Promise.all(Array.from({ length: 50 }, () => database.isReachable()));
      const took = performance.now() - start;

      expect(new Set(answers)).toEqual(new Set([false]));
      expect(took).toBeGreaterThan(2_900);
      expect(took).toBeLessThan(4_500);
      // Requests that wait together don't each take a connection.
      expect(sockets).toHaveLength(1);
      expect(logged()).toBe('Database: unreachable (no answer).');
    } finally {
      for (const socket of sockets) socket.destroy();
      await once(server.close(), 'close');
    }
  });
});

describe.skipIf(postgres === undefined)('with a database', () => {
  /** How many connections the server has to a database. */
  async function countConnections(url: string): Promise<number> {
    const client = await connect(postgres ?? '');
    try {
      const { rows } = await client.query<{ count: number }>(
        'select count(*)::int as count from pg_stat_activity where datname = $1',
        [new URL(url).pathname.slice(1)],
      );
      return rows[0]?.count ?? 0;
    } finally {
      await client.end();
    }
  }

  it('connects only when it is asked something, and lets go soon after', async () => {
    await withDatabase(async (url) => {
      const database = open(url);
      await sleep(200);
      expect(await countConnections(url)).toBe(0);

      // More than it may have at once.
      await Promise.all(
        Array.from({ length: 20 }, async () => database.db.execute('select pg_sleep(0.02)')),
      );
      expect(await countConnections(url)).toBeLessThanOrEqual(5);

      await expect.poll(() => countConnections(url), { timeout: 30_000 }).toBe(0);
      expect(await database.isReachable()).toBe(true);
      expect(logged()).toBe('');
    });
  }, 60_000);

  it('notices a database that goes away between requests, and one that returns', async () => {
    await withDatabase(async (url) => {
      const network = new Network();
      await network.up();
      const database = open(network.to(url));
      expect(await database.isReachable()).toBe(true);

      await network.down();
      // This would end the process if nothing listened for the lost connection.
      await expect
        .poll(logged, { timeout: 10_000 })
        .toMatch(/^Database: lost an idle connection \([\w ]+\)\.$/);
      expect(await database.isReachable()).toBe(false);
      expect(await database.isReachable()).toBe(false);

      await network.up();
      expect(await database.isReachable()).toBe(true);

      // It stops answering on a connection that stays open.
      network.silent = true;
      expect(await database.isReachable()).toBe(false);
      network.silent = false;
      await expect.poll(() => database.isReachable(), { timeout: 10_000 }).toBe(true);
      await database.close();
      opened.splice(0);
      await network.down();
    });
  });

  it('gives up on a query that gets no answer, after ten seconds', async () => {
    await withDatabase(async (url) => {
      const network = new Network();
      await network.up();
      const database = open(network.to(url));
      await database.db.execute('select 1');
      network.silent = true;
      const start = performance.now();
      await expect(database.db.execute('select 1')).rejects.toThrow();
      expect(performance.now() - start).toBeLessThan(12_000);
      await database.close();
      opened.splice(0);
      await network.down();
    });
  }, 30_000);

  it('survives losing a connection that a transaction holds, between two queries', async () => {
    await withDatabase(async (url) => {
      const database = open(url);
      const admin = await connect(url);
      const crash = vi.fn();
      process.once('uncaughtException', crash);
      const emit = vi.spyOn(Client.prototype, 'emit');
      const isLost = () => emit.mock.calls.some(([event]) => event === 'error');
      let next: Promise<unknown> = Promise.resolve();
      const run = database.db.transaction(async (tx) => {
        const { rows } = await tx.execute<{ pid: number }>('select pg_backend_pid() as pid');
        await admin.query('select pg_terminate_backend($1)', [rows[0]?.pid]);
        await vi.waitUntil(isLost);
        next = tx.execute('select 1');
        await next;
      });
      try {
        await expect(run).rejects.toThrow();
        // This is what would have ended the server.
        expect(crash).not.toHaveBeenCalled();
        await expect(next).rejects.toThrow();
        // The broken connection isn't used again.
        await database.db.transaction((tx) => tx.execute('select 1'));
        expect(await database.isReachable()).toBe(true);
      } finally {
        process.off('uncaughtException', crash);
        emit.mockRestore();
        await admin.end();
      }
    });
  });

  it('hides what Postgres says about a wrong password or name', async () => {
    const wrong = new URL(postgres ?? '');
    wrong.username = 'intruder';
    wrong.password = 's3cret';
    const missing = new URL(postgres ?? '');
    missing.pathname = '/no-such-database';

    expect(await open(wrong.href).isReachable()).toBe(false);
    expect(await open(missing.href).isReachable()).toBe(false);
    expect(log.mock.calls).toEqual([
      ['Database: unreachable (28P01).'],
      ['Database: unreachable (3D000).'],
    ]);
  });
});
