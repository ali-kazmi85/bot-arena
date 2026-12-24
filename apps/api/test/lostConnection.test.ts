import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { openDatabase } from '../src/database/client.ts';
import { applyMigrations } from '../src/database/migrations.ts';
import { connect, postgres, withDatabase } from './database.ts';
import { certificateFor, withProxy } from './databaseProxy.ts';
import type { Certificate } from './databaseProxy.ts';

let folder: string;
let trusted: Certificate;
let otherName: Certificate;

beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), 'bot-arena-migrations-'));
  mkdirSync(join(folder, 'meta'));
  writeFileSync(join(folder, '0000_bots.sql'), 'create table bots () /* the marker */');
  const entries = [{ idx: 0, version: '7', when: 1, tag: '0000_bots', breakpoints: true }];
  writeFileSync(join(folder, 'meta/_journal.json'), JSON.stringify({ entries }));
  trusted = certificateFor('IP:127.0.0.1');
  otherName = certificateFor('DNS:db.example.com');
});
afterAll(() => {
  rmSync(folder, { recursive: true, force: true });
  trusted.remove();
  otherName.remove();
});

/** Makes the client ask for an encrypted connection, and trust `certificate`. */
function encrypted(url: URL, certificate: Certificate): string {
  url.search = `?sslmode=require&channel_binding=require&sslrootcert=${certificate.path}`;
  return url.href;
}

const LOCK_HELD = `select count(*)::int as count from pg_locks l join pg_database d on d.oid = l.database
  where l.locktype = 'advisory' and l.granted and d.datname = current_database()`;

describe.skipIf(postgres === undefined)('a connection that goes silent', () => {
  // Short, but long enough for each step on a busy machine.
  const limits = { statement: 2_000, answer: 1_000, idle: 2_000 };

  it.each([false, true])(
    'fails the run during a migration, and leaves nothing behind (encrypted: %s)',
    async (isEncrypted) => {
      await withDatabase(async (url) => {
        const certificate = isEncrypted ? { certificate: trusted } : {};
        const silentFrom = (data: Buffer) => data.includes('the marker');
        await withProxy(url, { silentFrom, ...certificate }, async (proxy) => {
          const address = isEncrypted ? encrypted(proxy, trusted) : proxy.href;
          await expect(applyMigrations(address, { folder, limits })).rejects.toThrow(
            /^Database migration failed: 0000_bots\.sql: the database stopped answering$/,
          );
          // The proxy still holds the connection to the server, so only the server can end it. The
          // table would already be there if the lost run had stored it.
          await applyMigrations(url, { folder, limits: { others: 20_000 } });
        });
      });
    },
  );

  it('says so too while it stores the built-in bots', async () => {
    await withDatabase(async (url) => {
      const silentFrom = (data: Buffer) => data.includes('insert into "players"');
      await withProxy(url, { silentFrom }, async (proxy) => {
        await expect(applyMigrations(proxy.href, { bots: true, limits })).rejects.toThrow(
          /^Database migration failed: the database stopped answering$/,
        );
        await applyMigrations(url, { bots: true, limits: { others: 20_000 } });
      });
    });
  });

  it('fails a run that waits for its turn, and passes the turn on', async () => {
    await withDatabase(async (url) => {
      const holder = await connect(url);
      try {
        await holder.query('select pg_advisory_lock(4202612)');
        const silentFrom = (data: Buffer) => data.includes('pg_advisory_lock');
        await withProxy(url, { silentFrom }, async (proxy, received) => {
          const waiting = applyMigrations(proxy.href, {
            folder,
            limits: { ...limits, others: 4_000 },
          });
          const refused = expect(waiting).rejects.toThrow(/: the database stopped answering$/);
          await expect.poll(received).toContain('pg_advisory_lock');
          // The lost session is next, and gets the lock.
          await holder.query('select pg_advisory_unlock(4202612)');
          await refused;
          await applyMigrations(url, { folder, limits: { others: 20_000 } });
        });
      } finally {
        await holder.end();
      }
    });
  });

  it('fails the run if it never answers at all', async () => {
    await withDatabase(async (url) => {
      await withProxy(url, { silentFrom: () => true }, async (proxy) => {
        await expect(
          applyMigrations(proxy.href, { folder, limits: { ...limits, connect: 500 } }),
        ).rejects.toThrow('Database migration failed: timeout expired');
      });
    });
  });

  it("doesn't fail a run that is done, or hold it up", async () => {
    await withDatabase(async (url) => {
      // `X` is how a client says goodbye.
      const silentFrom = (data: Buffer) => data[0] === 'X'.charCodeAt(0);
      await withProxy(url, { silentFrom }, async (proxy, received) => {
        await applyMigrations(proxy.href, { folder, limits: { answer: 500 } });
        expect(received().endsWith('X\0\0\0\x04')).toBe(true);
      });
    });
  });
});

describe.skipIf(postgres === undefined)('an ordinary build', () => {
  it('waits for a database that wakes up, for longer than an answer can take', async () => {
    await withDatabase(async (url) => {
      await withProxy(url, { wakesIn: 4_000 }, async (proxy) => {
        await applyMigrations(proxy.href, { folder, limits: { statement: 2_000, answer: 1_000 } });
      });
    });
  });

  it('waits for another one for longer than a statement can take', async () => {
    await withDatabase(async (url) => {
      const holder = await connect(url);
      try {
        await holder.query('select pg_advisory_lock(4202612)');
        const run = applyMigrations(url, {
          folder,
          limits: { statement: 1_000, answer: 1_000, idle: 1_000 },
        });
        const early = await Promise.race([
          run.then(() => 'done'),
          new Promise((done) => setTimeout(done, 3_500, 'waiting')),
        ]);
        expect(early).toBe('waiting');
        expect((await holder.query(LOCK_HELD)).rows).toEqual([{ count: 1 }]);
        await holder.query('select pg_advisory_unlock(4202612)');
        await run;
      } finally {
        await holder.end();
      }
    });
  });

  it('has limits that leave room for both, and gives up a lost lock before others stop waiting', async () => {
    await withDatabase(async (url) => {
      const keepAlive = vi.spyOn(Socket.prototype, 'setKeepAlive');
      const timeout = vi.spyOn(Socket.prototype, 'setTimeout');
      const seconds = (list: unknown[][]) => list.map(([ms]) => Number(ms) / 1_000);
      await withProxy(url, {}, async (proxy, received) => {
        await applyMigrations(proxy.href, { folder });
        const limit = (name: string) =>
          [...received().matchAll(new RegExp(`${name}\\0\\0\\0.(\\d+)`, 'g'))].map(
            ([, ms]) => Number(ms) / 1_000,
          );
        expect(limit('lock_timeout')).toEqual([300, 10]);
        expect(limit('statement_timeout')).toEqual([240]);
        expect(limit('idle_session_timeout')).toEqual([30]);
        expect(limit('idle_in_transaction_session_timeout')).toEqual([30]);
      });
      expect(seconds(timeout.mock.calls)).toEqual([330, 270, 30]);
      expect(keepAlive.mock.calls).toContainEqual([true, 30_000]);
      keepAlive.mockRestore();
      timeout.mockRestore();
    });
  });
});

/**
 * Today, `pg` treats `require` like `verify-full`. Its next major version won't check the server's
 * certificate any more. If that makes these fail, don't change them: `applyMigrations` and
 * `openDatabase` then have to ask for `verify-full` themselves.
 */
describe.skipIf(postgres === undefined)('an address with sslmode=require', () => {
  const reach = {
    'the migration step': (url: string) => applyMigrations(url, { folder }),
    'the API': async (url: string) => {
      const { db, close } = openDatabase(url);
      try {
        await db.execute('select 1');
      } catch (error) {
        throw (error as Error).cause;
      } finally {
        await close();
      }
    },
  };

  it.each(Object.entries(reach))('encrypts, and is accepted, for %s', async (_name, connectTo) => {
    await withDatabase(async (url) => {
      await withProxy(url, { certificate: trusted }, async (proxy, received) => {
        await connectTo(encrypted(proxy, trusted));
        expect(received()).toContain('SCRAM-SHA-256');
      });
    });
  });

  it.each(Object.entries(reach))(
    'sends nothing to a server that has no trusted certificate for its name, for %s',
    async (_name, connectTo) => {
      await withDatabase(async (url) => {
        await withProxy(url, { certificate: trusted }, async (proxy, received) => {
          proxy.search = '?sslmode=require&channel_binding=require';
          await expect(connectTo(proxy.href)).rejects.toThrow(/self.signed/i);
          expect(received()).toBe('');
        });
        await withProxy(url, { certificate: otherName }, async (proxy, received) => {
          await expect(connectTo(encrypted(proxy, otherName))).rejects.toThrow(/altname/i);
          expect(received()).toBe('');
        });
      });
    },
  );

  it.each(Object.entries(reach))(
    'refuses a server that can not encrypt, for %s',
    async (_name, connectTo) => {
      await withProxy(postgres ?? '', {}, async (proxy, received) => {
        proxy.search = '?sslmode=require';
        await expect(connectTo(proxy.href)).rejects.toThrow('does not support SSL');
        expect(received()).not.toContain('user');
      });
    },
  );
});
