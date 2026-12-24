// The test harness itself.
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { addressOf, connect, overIPv4, postgres, withDatabase } from './database.ts';

const harness = resolve(import.meta.dirname, 'database.ts');
const children: ChildProcess[] = [];
afterAll(() => {
  for (const child of children) child.kill('SIGKILL');
});

/** Another run, which has a database and a copy of it until it is stopped. */
async function otherRun(): Promise<{ run: ChildProcess; names: string[] }> {
  const code = `
    const { withDatabase } = await import(${JSON.stringify(harness)});
    await withDatabase((url, withCopy) => withCopy(async (copy) => {
      console.log(new URL(url).pathname.slice(1), new URL(copy).pathname.slice(1));
      await new Promise((resolve) => setTimeout(resolve, 60_000));
    }));`;
  const run = spawn(process.execPath, ['--input-type=module', '--eval', code], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  children.push(run);
  const [names] = (await once(run.stdout, 'data')) as [Buffer];
  return { run, names: names.toString().trim().split(' ') };
}

/** How many of these databases there are. */
async function existing(names: string[]): Promise<number | null> {
  const client = await connect(postgres ?? '');
  try {
    const query = 'select from pg_database where datname = any($1)';
    return (await client.query(query, [names])).rowCount;
  } finally {
    await client.end();
  }
}

it('no address can lead a connection to itself', () => {
  const [before, after] = ['postgres://me:localhost@', ':55432/localhost'];
  for (const host of ['localhost', '127.0.0.1']) {
    expect(overIPv4(before + host + after)).toBe(`${before}127.0.0.1${after}`);
  }
});

describe.skipIf(postgres === undefined)('withDatabase', () => {
  it('uses such an address for every database', () => {
    for (const url of [postgres ?? '', addressOf('other')]) {
      expect(new URL(url).hostname).toBe('127.0.0.1');
    }
  });

  it('removes the database, also after a failure', async () => {
    let names: string[] = [];
    const run = withDatabase((url, withCopy) =>
      withCopy(async (copy) => {
        names = [url, copy].map((address) => new URL(address).pathname.slice(1));
        expect(await existing(names)).toBe(2);
        throw new Error('the test failed');
      }),
    );

    await expect(run).rejects.toThrow('the test failed');
    expect(names[0]).toMatch(/^bot_arena_test_/);
    expect(await existing(names)).toBe(0);
  });

  it.each(['SIGINT', 'SIGKILL'] as const)(
    'cleans up after a run that %s stopped, and leaves one that is still going',
    async (signal) => {
      const [stopped, going] = await Promise.all([otherRun(), otherRun()]);
      expect(await existing(stopped.names)).toBe(2);
      stopped.run.kill(signal);
      await once(stopped.run, 'exit');

      await expect
        .poll(
          async () => {
            // Several at once, as when test files start together.
            const others = Array.from({ length: 4 }, () => withDatabase(() => Promise.resolve()));
            await Promise.all(others);
            return existing(stopped.names);
          },
          { timeout: 30_000 },
        )
        .toBe(0);
      expect(await existing(going.names)).toBe(2);
      going.run.kill('SIGKILL');
    },
    60_000,
  );
});
