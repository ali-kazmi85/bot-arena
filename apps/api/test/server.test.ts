// Runs the API as a plain Node program, with nothing from Vercel.
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { globSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../../..');
const commit = 'fa1eade47b73733d6312d5abfad33ce9e4068081';
let server: ChildProcess;
let address: string;

async function freePort(): Promise<number> {
  const listener = createServer().listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const { port } = listener.address() as AddressInfo;
  await once(listener.close(), 'close');
  return port;
}

/** Starts the API with only these variables, so that it can't depend on one that a host sets. */
async function start(env: Record<string, string>) {
  const server = spawn(process.execPath, [resolve(root, 'apps/api/src/server.ts')], {
    env,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const [output] = (await Promise.race([
    once(server.stdout, 'data'),
    once(server, 'exit').then(() => Promise.reject(new Error('the server stopped'))),
  ])) as [Buffer];
  return { server, output: output.toString() };
}

async function stop(server: ChildProcess) {
  if (server.exitCode !== null) return;
  const exited = once(server, 'exit');
  server.kill();
  await exited;
}

beforeAll(async () => {
  const port = await freePort();
  address = `http://127.0.0.1:${port}`;
  ({ server } = await start({ API_PORT: String(port), COMMIT_SHA: commit }));
});

afterAll(() => stop(server));

it.each([
  [{}, '127.0.0.1'],
  [{ API_HOST: '' }, '127.0.0.1'],
  [{ API_HOST: '0.0.0.0' }, '0.0.0.0'],
])('with %j, listens on %s', async (env, host) => {
  const port = await freePort();
  const { server, output } = await start({ ...env, API_PORT: String(port) });
  try {
    // The address the system reports, not the one that was asked for.
    expect(output).toBe(`API listening on ${host}, port ${port}\n`);
  } finally {
    await stop(server);
  }
});

it('answers requests and reports its commit', async () => {
  const health = await fetch(`${address}/api/health`);
  expect(health.status).toBe(200);
  expect(await health.json()).toEqual({ status: 'ok', commit });

  const unknown = await fetch(`${address}/api/nope`);
  expect(unknown.status).toBe(404);
  expect(await unknown.json()).toEqual({ error: 'not-found' });
});

it('names no host outside apps/vercel', () => {
  const files = globSync('{apps/{api,web},packages/*}/{src/**/*.{ts,tsx},package.json}', {
    cwd: root,
    exclude: ['**/node_modules/**', '**/*.test.ts'],
  });

  expect(files).toContain('apps/api/src/app.ts');
  expect(files).toContain('apps/api/package.json');
  expect(
    files.filter((file) => /vercel|neon/i.test(readFileSync(resolve(root, file), 'utf8'))),
  ).toEqual([]);
});
