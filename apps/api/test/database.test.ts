// The test harness itself.
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { connect, postgres, withDatabase } from './database.ts';

const harness = resolve(import.meta.dirname, 'database.ts');
const children: ChildProcess[] = [];
afterAll(() => {
  for (const child of children) child.kill('SIGKILL');
});

/** Another run, which has a database until it is stopped. */
async function otherRun(): Promise<{ run: ChildProcess; name: string }> {
  const code = `
    const { withDatabase } = await import(${JSON.stringify(harness)});
    await withDatabase(async (url) => {
      console.log(new URL(url).pathname.slice(1));
      await new Promise((resolve) => setTimeout(resolve, 60_000));
    });`;
  const run = spawn(process.execPath, ['--input-type=module', '--eval', code], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  children.push(run);
  const [name] = (await once(run.stdout, 'data')) as [Buffer];
  return { run, name: name.toString().trim() };
}

async function exists(name: string): Promise<boolean> {
  const client = await connect(postgres ?? '');
  try {
    const query = 'select from pg_database where datname = $1';
    return (await client.query(query, [name])).rowCount === 1;
  } finally {
    await client.end();
  }
}

describe.skipIf(postgres === undefined)('withDatabase', () => {
  it('removes the database, also after a failure', async () => {
    let name = '';
    const run = withDatabase((url) => {
      name = new URL(url).pathname.slice(1);
      return Promise.reject(new Error('the test failed'));
    });

    await expect(run).rejects.toThrow('the test failed');
    expect(name).toMatch(/^bot_arena_test_/);
    expect(await exists(name)).toBe(false);
  });

  it.each(['SIGINT', 'SIGKILL'] as const)(
    'cleans up after a run that %s stopped, and leaves one that is still going',
    async (signal) => {
      const [stopped, going] = await Promise.all([otherRun(), otherRun()]);
      expect(await exists(stopped.name)).toBe(true);
      stopped.run.kill(signal);
      await once(stopped.run, 'exit');

      await expect
        .poll(
          async () => {
            // Several at once, as when test files start together.
            const others = Array.from({ length: 4 }, () => withDatabase(() => Promise.resolve()));
            await Promise.all(others);
            return exists(stopped.name);
          },
          { timeout: 30_000 },
        )
        .toBe(false);
      expect(await exists(going.name)).toBe(true);
      going.run.kill('SIGKILL');
    },
    60_000,
  );
});
