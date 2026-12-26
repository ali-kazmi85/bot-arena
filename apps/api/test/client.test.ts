import { once } from 'node:events';
import { connect as connectSocket, createServer } from 'node:net';
import type { AddressInfo, Socket } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { sql } from 'drizzle-orm';
import { Client } from 'pg';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  expectTypeOf,
  it,
  onTestFinished,
  vi,
} from 'vitest';
import type { MockInstance } from 'vitest';
import { openDatabase } from '../src/database/client.ts';
import type { Database } from '../src/database/client.ts';
import { connect, postgres, withDatabase } from './database.ts';
import { certificateFor, hurryCommits, withProxy } from './databaseProxy.ts';
import type { Certificate } from './databaseProxy.ts';

/** The name that a test's own connection gives, if it isn't to be counted. */
const TESTS_OWN = 'test';
let log: MockInstance<typeof console.error>;
const logged = () => log.mock.calls.flat().join('\n');
const opened: Database[] = [];

const open = (url: string, limits?: Parameters<typeof openDatabase>[1]) => {
  const database = openDatabase(url, limits);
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

/**
 * The answer, or `'too late'` after so many milliseconds. On a busy machine, both timers of one
 * process are late together, so this only notices an answer that waits for longer than it should.
 */
const within = <T>(milliseconds: number, answer: Promise<T>) =>
  Promise.race([answer, sleep(milliseconds, 'too late' as const, { ref: false })]);

/** Stands between the API and Postgres, so that a test can take the database away. */
class Network {
  silent = false;
  /** Of its address. */
  get port() {
    return String(this.#port);
  }
  /** What Postgres says is lost, but it still hears everything. */
  isMuted = false;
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
        if (!this.silent && !(this.isMuted && from === other)) to.write(data);
      });
      from.on('error', () => undefined);
      from.on('close', () => {
        this.#sockets.delete(from);
        // A silent network doesn't tell the other side.
        if (!this.silent) to.destroy();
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
    ['postgres://owner:s3cret@db-host.invalid/arena-db?port=99999', 'ERR_SOCKET_BAD_PORT'],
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
      const answers = Promise.all(Array.from({ length: 50 }, () => database.isReachable()));

      expect(await within(4_500, answers)).toEqual(Array(50).fill(false));
      expect(performance.now() - start).toBeGreaterThan(2_900);
      // Requests that wait together don't each take a connection.
      expect(sockets).toHaveLength(1);
      expect(logged()).toBe('Database: unreachable (no answer).');
    } finally {
      for (const socket of sockets) socket.destroy();
      await once(server.close(), 'close');
    }
  });
});

/** Asks for more often than there are places, and returns why each attempt failed. */
async function failOften(url: string) {
  const database = open(url, { closeTimeout: 100 });
  const reasons: unknown[] = [];
  for (let round = 0; round < 4; round += 1) {
    const queries = Array.from({ length: 5 }, async () => database.db.execute('select 1'));
    const results = await within(20_000, Promise.allSettled(queries));
    if (results === 'too late') throw new Error(`Round ${round} got no answer.`);
    for (const result of results) {
      if (result.status === 'rejected') reasons.push((result.reason as Error).cause);
    }
  }
  // None was ever open, so none was lost.
  expect(logged()).toBe('');
  return reasons;
}

/** Runs `use` with the address of a server that answers like this, and never hangs up. */
async function withStandIn(answer: string, search: string, use: (url: string) => Promise<void>) {
  const sockets: Socket[] = [];
  const server = createServer({ allowHalfOpen: true }, (socket) => {
    sockets.push(socket);
    socket.on('error', () => undefined);
    socket.once('data', () => socket.write(answer));
  });
  await once(server.listen(0, '127.0.0.1'), 'listening');
  try {
    await use(`postgres://a:b@127.0.0.1:${(server.address() as AddressInfo).port}/c${search}`);
  } finally {
    for (const socket of sockets) socket.destroy();
    await once(server.close(), 'close');
  }
}

describe('a connection that fails while it opens', () => {
  const fatal = 'SFATAL\0VFATAL\0C53300\0Mtoo many connections\0\0';
  it.each([
    [
      'an error',
      `E\0\0\0${String.fromCharCode(fatal.length + 4)}${fatal}`,
      '',
      { code: '53300', message: 'too many connections' },
    ],
    [
      'no encryption',
      'N',
      '?sslmode=require',
      { message: 'The server does not support SSL connections' },
    ],
  ])('gives its place back if the answer is %s, and nobody hangs up', async (...given) => {
    const [, answer, search, reason] = given;
    await withStandIn(answer, search, async (url) => {
      expect(await failOften(url)).toMatchObject(Array(20).fill(reason));
    });
  });
});

describe.skipIf(postgres === undefined)('with a database', () => {
  /**
   * How many connections the server has to a database, without those of `connect(url, TESTS_OWN)`.
   * Postgres lists its own processes there too, such as the one that tidies up now and then.
   */
  async function countConnections(url: string): Promise<number> {
    const client = await connect(postgres ?? '');
    try {
      const { rows } = await client.query<{ count: number }>(
        `select count(*)::int as count from pg_stat_activity
         where datname = $1 and backend_type = 'client backend' and application_name <> $2`,
        [new URL(url).pathname.slice(1), TESTS_OWN],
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

  it('has no more than five while queries that it gave up on wait for a lock', async () => {
    await withDatabase(async (url) => {
      const admin = await connect(url, TESTS_OWN);
      try {
        await admin.query('create table busy ()');
        await admin.query('begin; lock table busy');
        const database = open(url, { queryTimeout: 300, closeTimeout: 30_000 });
        for (let round = 0; round < 3; round += 1) {
          const queries = Array.from({ length: 5 }, async () =>
            database.db.execute('select from busy'),
          );
          for (const result of await Promise.allSettled(queries)) {
            expect(result).toMatchObject({ reason: { cause: { message: 'Query read timeout' } } });
          }
          expect(await countConnections(url)).toBeLessThanOrEqual(5);
        }
        // They are gone although the lock is still there.
        await expect.poll(() => countConnections(url)).toBe(0);
        expect(logged()).toBe('');
      } finally {
        await admin.end();
      }
    });
  });

  /**
   * Runs ten queries that fail, whose connections the pool closes, then ten good ones, three times.
   * Postgres seems to take so many milliseconds to close its side of a connection, or for ever.
   */
  async function closeSlowly(milliseconds: number, closeTimeout: number) {
    let [now, most] = [0, 0];
    const results: string[] = [];
    const sockets: Socket[] = [];
    await withDatabase(async (url) => {
      const server = createServer({ allowHalfOpen: true }, (socket) => {
        sockets.push(socket);
        now += 1;
        most = Math.max(most, now);
        const other = connectSocket(Number(new URL(url).port || 5432), '127.0.0.1');
        for (const side of [socket, other]) side.on('error', () => undefined);
        socket.on('data', (data) => other.write(data));
        other.on('data', (data) => socket.write(data));
        socket.on('end', () => {
          if (milliseconds === Infinity) return;
          setTimeout(() => {
            now -= 1;
            socket.end();
          }, milliseconds);
        });
        socket.on('close', () => other.destroy());
      });
      await once(server.listen(0, '127.0.0.1'), 'listening');
      const address = new URL(url);
      address.host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
      const database = open(address.href, { closeTimeout });
      const all = (query: string) =>
        Promise.allSettled(Array.from({ length: 10 }, async () => database.db.execute(query)));
      for (let round = 0; round < 3; round += 1) {
        await all('select 1 / 0');
        results.push(...(await all('select 1')).map(({ status }) => status));
      }
      await database.close();
      opened.splice(0);
      for (const socket of sockets) socket.destroy();
      await once(server.close(), 'close');
    });
    return { most, results };
  }

  it('has no more than five while others are still closing', async () => {
    const { most, results } = await closeSlowly(50, 30_000);
    expect(most).toBe(5);
    expect(results).toEqual(Array(30).fill('fulfilled'));
  });

  it('doesn’t wait for ever for one that never closes', async () => {
    const { results } = await closeSlowly(Infinity, 100);
    expect(results).toEqual(Array(30).fill('fulfilled'));
  });

  it('gives its place back if it has no password', async () => {
    const address = new URL(postgres ?? '');
    address.password = '';
    const reason = { message: expect.stringContaining('password must be a string') as string };
    expect(await failOften(address.href)).toMatchObject(Array(20).fill(reason));
  });

  describe('encrypted', () => {
    let trusted: Certificate;
    let otherName: Certificate;
    beforeAll(() => {
      trusted = certificateFor('IP:127.0.0.1');
      otherName = certificateFor('DNS:db.example.com');
    });
    afterAll(() => {
      trusted.remove();
      otherName.remove();
    });
    const trusting = (url: string, { path }: Certificate) =>
      `${url}?sslmode=require&sslrootcert=${path}`;

    it('gives its place back if the certificate is for another name', async () => {
      await withProxy(postgres ?? '', { certificate: otherName }, async ({ href }) => {
        const reasons = await failOften(trusting(href, otherName));
        const reason = { code: 'ERR_TLS_CERT_ALTNAME_INVALID' };
        expect(reasons).toMatchObject(Array(20).fill(reason));
      });
    });

    it.each([
      ['in the middle of a query', 'select 2', 'Query read timeout', { queryTimeout: 2_000 }],
      ['while it closes', 'X\0\0\0\x04', 'division by zero', {}],
    ])('gives its place back if the network goes silent %s', async (...given) => {
      const [, last, message, limits] = given;
      const silentFrom = (data: Buffer) => data.includes(last);
      await withProxy(postgres ?? '', { silentFrom, certificate: trusted }, async ({ href }) => {
        const database = open(trusting(href, trusted), { ...limits, closeTimeout: 100 });
        const all = (query: string) =>
          Promise.allSettled(Array.from({ length: 5 }, async () => database.db.execute(query)));
        for (let round = 0; round < 3; round += 1) {
          const failed = await all(last.startsWith('select') ? last : 'select 1 / 0');
          expect(failed).toMatchObject(Array(5).fill({ reason: { cause: { message } } }));
          // It says no after three seconds, also if only the computer is busy.
          await expect.poll(() => database.isReachable()).toBe(true);
        }
        await database.close();
        opened.splice(0);
      });
    });
  });

  it('notices a database that goes away between requests, and one that returns', async () => {
    await withDatabase(async (url) => {
      const network = new Network();
      await network.up();
      const database = open(network.to(url));
      expect(await database.isReachable()).toBe(true);

      await network.down();
      // This would end the process if nothing listened for the lost connection.
      await expect.poll(logged).toMatch(/^Database: lost an idle connection \([\w ]+\)\.$/);
      expect(await database.isReachable()).toBe(false);
      expect(await database.isReachable()).toBe(false);

      await network.up();
      expect(await database.isReachable()).toBe(true);

      // It stops answering on a connection that stays open.
      network.silent = true;
      expect(await database.isReachable()).toBe(false);
      network.silent = false;
      await expect.poll(() => database.isReachable()).toBe(true);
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
      await expect(within(12_000, database.db.execute('select 1'))).rejects.toThrow();
      await database.close();
      opened.splice(0);
      await network.down();
    });
  });

  it('survives losing a connection that a transaction holds, between two queries', async () => {
    await withDatabase(async (url) => {
      const database = open(url);
      const admin = await connect(url);
      const crash = vi.fn();
      process.once('uncaughtException', crash);
      const emit = vi.spyOn(Client.prototype, 'emit');
      const isLost = () => emit.mock.calls.some(([event]) => event === 'error');
      let next: Promise<unknown> = Promise.resolve();
      const run = database.transaction(async (tx) => {
        const { rows } = await tx.execute<{ pid: number }>('select pg_backend_pid() as pid');
        await admin.query('select pg_terminate_backend($1)', [rows[0]?.pid]);
        await vi.waitUntil(isLost, { timeout: 10_000 });
        next = tx.execute('select 1');
        await next;
      });
      try {
        await expect(run).rejects.toThrow();
        // This is what would have ended the server.
        expect(crash).not.toHaveBeenCalled();
        await expect(next).rejects.toThrow();
        // The broken connection isn't used again.
        await database.transaction((tx) => tx.execute('select 1'));
        expect(await database.isReachable()).toBe(true);
      } finally {
        process.off('uncaughtException', crash);
        emit.mockRestore();
        await admin.end();
      }
    });
  });

  it('gives the place of a lost connection to a request that waits for one', async () => {
    await withDatabase(async (url) => {
      const database = open(url);
      const admin = await connect(url, TESTS_OWN);
      const emit = vi.spyOn(Client.prototype, 'emit');
      // Only a pool's connections can be released.
      const lost = () =>
        emit.mock.contexts.filter(
          (client, index) =>
            emit.mock.calls[index]?.[0] === 'end' && 'release' in (client as object),
        ).length;
      try {
        // They hold every connection until all are lost.
        let held = 0;
        const holders = Array.from({ length: 5 }, () =>
          database.transaction(async (tx) => {
            await tx.execute('select 1');
            held += 1;
            await vi.waitUntil(() => lost() === 5, { timeout: 30_000 });
          }),
        );
        const results = Promise.allSettled(holders);
        await vi.waitUntil(() => held === 5, { timeout: 30_000 });
        const waiting = database.transaction((tx) => tx.execute('select 1'));
        await admin.query(
          `select pg_terminate_backend(pid) from pg_stat_activity
           where datname = current_database() and pid <> pg_backend_pid()`,
        );
        expect((await results).map(({ status }) => status)).toEqual(Array(5).fill('rejected'));
        await expect(waiting).resolves.toMatchObject({ rowCount: 1 });
      } finally {
        emit.mockRestore();
        await admin.end();
      }
    });
  });

  describe('a transaction', () => {
    const add = (text: string) => sql`insert into notes values (${text})`;
    const pidOf = async (db: Pick<Database['db'], 'execute'>) =>
      (await db.execute<{ pid: number }>('select pg_backend_pid() as pid')).rows[0]?.pid;

    /** The limit for a query, in tests where only the commit is to take too long. */
    const PATIENT = 30_000;

    /** How many connections other than `admin` are doing something. */
    const busyConnections = async (admin: Client) => {
      const { rows } = await admin.query(
        `select from pg_stat_activity where datname = current_database()
         and pid <> pg_backend_pid() and state <> 'idle'`,
      );
      return rows.length;
    };

    /** With an empty table `notes`, and `admin`, a connection that isn't the pool's. */
    async function withNotes(
      run: (parts: {
        database: Database;
        network: Network;
        admin: Client;
        notes: () => Promise<string[]>;
      }) => Promise<void>,
      // Queries that should succeed have to do so within this, also on a busy machine.
      queryTimeout = 1_000,
    ) {
      await withDatabase(async (url) => {
        const network = new Network();
        await network.up();
        const admin = await connect(url);
        const database = open(network.to(url), { queryTimeout });
        try {
          await admin.query('create table notes (text text unique); create table busy ()');
          await run({
            database,
            network,
            admin,
            notes: async () => {
              const { rows } = await admin.query<{ text: string }>('select text from notes');
              return rows.map(({ text }) => text).sort();
            },
          });
        } finally {
          await admin.end();
          await database.close();
          opened.splice(0);
          await network.down();
        }
      });
    }

    it('can only be started with the one that is safe', () => {
      expectTypeOf<Database['db']>().not.toHaveProperty('transaction');
      expectTypeOf<Database>().toHaveProperty('transaction');
    });

    it.each([
      ['after it was given up', false],
      ['while it is being undone', true],
    ])('stores nothing if a query is blocked until %s', async (_when, isUndoing) => {
      await withNotes(async ({ database, admin, notes }) => {
        const asked = vi.spyOn(Client.prototype, 'query');
        onTestFinished(() => {
          asked.mockRestore();
        });
        const isUndone = () =>
          asked.mock.calls.some(([query]) => (query as { text?: string }).text === 'rollback');
        await admin.query('begin; lock table busy');
        const failed = database.transaction(async (tx) => {
          await tx.execute(add('lost'));
          await tx.execute('select from busy');
        });
        const outcome = expect(failed).rejects.toThrow('Failed query');
        await (isUndoing ? vi.waitUntil(isUndone, { timeout: 10_000 }) : outcome);
        await admin.query('commit');
        await outcome;

        // Neither of these ends up in what the failed one left behind.
        await database.db.execute(add('single'));
        await database.transaction((tx) => tx.execute(add('together')));
        expect(await notes()).toEqual(['single', 'together']);
        // Nor does its first query take effect later.
        await expect.poll(() => busyConnections(admin)).toBe(0);
        expect(await notes()).toEqual(['single', 'together']);
      });
    });

    it('gives its connection back if not even its start gets an answer', async () => {
      await withNotes(async ({ database, network, notes }) => {
        const all = <T>(run: () => Promise<T>) =>
          Promise.allSettled(Array.from({ length: 5 }, run));
        // Opens every connection that the pool can have.
        await all(() => database.db.execute('select pg_sleep(0.1)'));
        network.silent = true;
        const run = vi.fn(() => Promise.resolve());
        const results = await all(() => database.transaction(run));
        expect(results.map(({ status }) => status)).toEqual(Array(5).fill('rejected'));
        expect(run).not.toHaveBeenCalled();

        network.silent = false;
        expect(await database.isReachable()).toBe(true);
        await database.transaction((tx) => tx.execute(add('kept')));
        expect(await notes()).toEqual(['kept']);
        // They weren't lost, but given up on.
        expect(logged()).toBe('');
      });
    });

    it('may be stored although its end got no answer, and the next one is separate', async () => {
      await withNotes(async ({ database, network, notes }) => {
        const stopHurrying = hurryCommits(network, 1_000);
        const failed = database.transaction(async (tx) => {
          await tx.execute(add('stored'));
          network.isMuted = true;
        });
        await expect(failed).rejects.toThrow('Query read timeout');
        stopHurrying();
        network.isMuted = false;
        await database.transaction((tx) => tx.execute(add('next')));
        expect(await notes()).toEqual(['next', 'stored']);
      }, PATIENT);
    });

    it('is undone if its end takes too long, and the next one is separate', async () => {
      await withNotes(async ({ database, network, admin, notes }) => {
        // The commit waits for as long as the test has this lock.
        await admin.query('select pg_advisory_lock(1)');
        await admin.query(`
          create function wait() returns trigger language plpgsql
            as 'begin perform pg_advisory_xact_lock(1); return null; end';
          create constraint trigger slow after insert on notes deferrable initially deferred
            for each row when (new.text = 'slow') execute function wait()`);
        const stopHurrying = hurryCommits(network, 1_000);
        const failed = database.transaction((tx) => tx.execute(add('slow')));
        await expect(failed).rejects.toThrow('Query read timeout');
        stopHurrying();
        await database.transaction((tx) => tx.execute(add('next')));
        // It can't be stored any more once the lock is gone.
        await expect.poll(() => busyConnections(admin)).toBe(0);
        await admin.query('select pg_advisory_unlock(1)');
        expect(await notes()).toEqual(['next']);
      }, PATIENT);
    });

    it('is undone if our own code or a query fails, and keeps its connection', async () => {
      await withNotes(async ({ database, notes }) => {
        const pid = await pidOf(database.db);
        const ours = database.transaction(async (tx) => {
          await tx.execute(add('one'));
          throw new Error('changed our mind');
        });
        await expect(ours).rejects.toThrow('changed our mind');
        const twice = database.transaction(async (tx) => {
          await tx.execute(add('two'));
          await tx.execute(add('two'));
        });
        await expect(twice).rejects.toMatchObject({ cause: { code: '23505' } });
        const caught = database.transaction(async (tx) => {
          await tx.execute(add('three'));
          await tx.execute(add('three')).catch(() => undefined);
        });
        await expect(caught).rejects.toThrow('A query of the transaction failed');

        expect(await notes()).toEqual([]);
        expect(await pidOf(database.db)).toBe(pid);
        expect(await database.transaction((tx) => pidOf(tx))).toBe(pid);
      });
    });

    it('refuses a query that comes after its end, wherever it was going', async () => {
      await withNotes(async ({ database, notes }) => {
        const pid = await pidOf(database.db);
        let end: () => void = () => undefined;
        const ended = new Promise<void>((resolve) => (end = resolve));
        let late: Promise<unknown> = Promise.resolve();
        // As when one of several things at once fails, and another then goes on.
        const failed = database.transaction((tx) => {
          late = ended.then(() => tx.execute(add('late')));
          return Promise.all([late, tx.execute('select 1 / 0')]);
        });
        await expect(failed).rejects.toMatchObject({ cause: { code: '22012' } });
        end();
        await expect(late).rejects.toMatchObject({
          cause: { message: 'This transaction has already ended' },
        });

        // Nor can it get into the next one on that connection, or be added after a success.
        let kept: Pick<Database['db'], 'execute'> | undefined;
        await database.transaction(async (tx) => {
          kept = tx;
          await tx.execute(add('one'));
        });
        const next = database.transaction(async (tx) => {
          expect(await pidOf(tx)).toBe(pid);
          await expect(kept?.execute(add('late'))).rejects.toThrow();
          await tx.execute(add('two'));
        });
        await next;
        expect(await notes()).toEqual(['one', 'two']);
      });
    });

    it('is undone if a query took too long, even if that was caught and it finished', async () => {
      await withNotes(async ({ database, admin, notes }) => {
        await admin.query('begin; lock table busy');
        const failed = database.transaction(async (tx) => {
          await tx.execute(add('before'));
          const slow = sql`with waited as (select count(*) from busy)
            insert into notes select 'slow' from waited`;
          await tx.execute(slow).catch(() => undefined);
          // The query that we gave up on finishes now, so Postgres sees nothing wrong.
          await admin.query('commit');
          await tx.execute(add('after'));
        });
        await expect(failed).rejects.toThrow('A query of the transaction failed');
        await expect(failed).rejects.toMatchObject({
          cause: { message: 'Query read timeout' },
        });
        await database.db.execute(add('next'));
        expect(await notes()).toEqual(['next']);
      });
    });

    it('is undone if a query fails that nobody waited for', async () => {
      await withNotes(async ({ database, notes }) => {
        const failed = database.transaction((tx) => {
          tx.execute(add('one')).catch(() => undefined);
          tx.execute('select 1 / 0').catch(() => undefined);
          return Promise.resolve();
        });
        await expect(failed).rejects.toThrow('A query of the transaction failed');
        expect(await notes()).toEqual([]);
      });
    });

    it('loses its locks soon after the API goes silent, and stores nothing', async () => {
      await withNotes(async ({ database, network, admin, notes }) => {
        await admin.query(`insert into notes values ('locked')`);
        const failed = database.transaction(async (tx) => {
          await tx.execute(add('lost'));
          await tx.execute(sql`select from notes where text = 'locked' for update`);
          network.silent = true;
          await tx.execute('select 1');
        });
        await expect(failed).rejects.toThrow();
        // Would wait for as long as the lock is there.
        await admin.query(`set statement_timeout = 10000`);
        await admin.query(`select from notes where text = 'locked' for update`);
        expect(await notes()).toEqual(['locked']);

        network.silent = false;
        await expect.poll(() => database.isReachable()).toBe(true);
        await database.transaction((tx) => tx.execute(add('next')));
        // The limit was only for that transaction.
        const { rows } = await database.db.execute('show idle_in_transaction_session_timeout');
        expect(rows).toEqual([{ idle_in_transaction_session_timeout: '0' }]);
        expect(await notes()).toEqual(['locked', 'next']);
      });
    });

    it('is not needed for a single query, whose busy connection is dropped too', async () => {
      await withNotes(async ({ database, admin, notes }) => {
        const pid = await pidOf(database.db);
        await admin.query('begin; lock table busy');
        await expect(database.db.execute('select from busy')).rejects.toThrow();
        expect(await pidOf(database.db)).not.toBe(pid);
        await database.db.execute(add('kept'));
        await admin.query('commit');
        expect(await notes()).toEqual(['kept']);
      });
    });

    it('leaves the database reachable once those that hold every connection fail', async () => {
      await withNotes(async ({ database, admin }) => {
        await admin.query('begin; lock table busy');
        const stuck = Array.from({ length: 5 }, () =>
          database.transaction((tx) => tx.execute('select from busy')),
        );
        const results = Promise.allSettled(stuck);
        // Waits for a connection, for less than its three seconds.
        expect(await database.isReachable()).toBe(true);
        expect((await results).map(({ status }) => status)).toEqual(Array(5).fill('rejected'));
        await admin.query('commit');
        // Nothing has to succeed within this limit, so it can be short.
      }, 300);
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
