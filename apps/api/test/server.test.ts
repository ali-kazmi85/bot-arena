// Runs the API as a plain Node program, with nothing from Vercel.
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { globSync, readFileSync } from 'node:fs';
import { get } from 'node:http';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { VISITOR_LIMITS } from '../src/visitors.ts';
import { postgres } from './database.ts';
import { askFromMadeUpAddresses } from './madeUpAddresses.ts';

const root = resolve(import.meta.dirname, '../../..');
const commit = 'fa1eade47b73733d6312d5abfad33ce9e4068081';
const signIn = 'not-configured';
/** So that a server that starts although it shouldn't doesn't outlive the tests. */
const started: ChildProcess[] = [];
let address: string;

async function freePort(): Promise<number> {
  const listener = createServer().listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const { port } = listener.address() as AddressInfo;
  await once(listener.close(), 'close');
  return port;
}

/** Starts the API with only these variables, so that it can't depend on one that a host sets. */
async function start(env: Record<string, string>, entry = 'src/server.ts') {
  const server = spawn(process.execPath, [resolve(root, 'apps/api', entry)], {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  started.push(server);
  let errors = '';
  server.stderr.on('data', (chunk: Buffer) => (errors += chunk.toString()));
  const [output] = (await Promise.race([
    once(server.stdout, 'data'),
    once(server, 'close').then(() => Promise.reject(new Error(`the server stopped: ${errors}`))),
  ])) as [Buffer];
  return { server, output: output.toString() };
}

async function stop(server: ChildProcess) {
  if (server.exitCode !== null || server.signalCode !== null) return;
  const exited = once(server, 'exit');
  server.kill();
  await exited;
}

beforeAll(async () => {
  const port = await freePort();
  address = `http://127.0.0.1:${port}`;
  await start({ API_PORT: String(port), COMMIT_SHA: commit });
});

afterAll(() => Promise.all(started.map(stop)));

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
  expect(await health.json()).toEqual({ status: 'ok', commit, database: 'not-configured', signIn });

  const unknown = await fetch(`${address}/api/nope`);
  expect(unknown.status).toBe(404);
  expect(await unknown.json()).toEqual({ error: 'not-found' });
});

it('limits each visitor by the connection, whatever address the client makes up', async () => {
  const port = await freePort();
  const { server } = await start({ API_PORT: String(port) });
  try {
    const statuses = await askFromMadeUpAddresses(`http://127.0.0.1:${port}`);
    expect(statuses).toEqual([...Array<number>(VISITOR_LIMITS.perMinute).fill(404), 429, 429]);
    expect((await fetch(`http://127.0.0.1:${port}/api/health`)).status).toBe(200);
  } finally {
    await stop(server);
  }
});

describe('with a DATABASE_URL', () => {
  const remote = 'postgres://me:s3cret@db.invalid/arena';

  async function health(env: Record<string, string>) {
    const port = await freePort();
    const { server } = await start({ ...env, API_PORT: String(port) });
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/health`);
      return { status: response.status, body: await response.json() };
    } finally {
      await stop(server);
    }
  }

  it.skipIf(postgres === undefined)('reports a database that answers', async () => {
    expect(await health({ DATABASE_URL: postgres ?? '' })).toEqual({
      status: 200,
      body: { status: 'ok', commit: null, database: 'ok', signIn },
    });
  });

  it('starts while the database is down, and says so', async () => {
    expect(await health({ DATABASE_URL: 'postgres://me:s3cret@127.0.0.1:1/arena' })).toEqual({
      status: 503,
      body: { status: 'unavailable', commit: null, database: 'unreachable', signIn },
    });
  });

  // As in a container on another host.
  it('uses a database elsewhere only if it is told that it may', async () => {
    const allowed = await health({ DATABASE_URL: remote, ALLOW_REMOTE_DATABASE: 'true' });
    expect(allowed.status).toBe(503);

    for (const ALLOW_REMOTE_DATABASE of ['', 'false', '1', 'TRUE', ' true']) {
      const env = { DATABASE_URL: remote, ALLOW_REMOTE_DATABASE };
      await expect(health(env), ALLOW_REMOTE_DATABASE).rejects.toThrow('the server stopped');
    }
  });
});

describe('the fake Google', () => {
  const dev = 'dev/server.ts';

  it.each([
    [{ FAKE_SIGN_IN: 'true' }, 'FAKE_SIGN_IN is set'],
    [{ FAKE_SIGN_IN: 'true', NODE_ENV: 'development' }, 'FAKE_SIGN_IN is set'],
    [{ FAKE_SIGN_IN: 'false' }, 'FAKE_SIGN_IN is set'],
  ])('stops the server with %j', async (env, reason) => {
    const API_PORT = String(await freePort());
    await expect(start({ ...env, API_PORT })).rejects.toThrow(reason);
  });

  it.each([
    [{}, 'lets anyone sign in as anyone'],
    [{ FAKE_SIGN_IN: 'yes' }, 'lets anyone sign in as anyone'],
    [{ FAKE_SIGN_IN: 'true', NODE_ENV: 'production' }, 'only for this machine'],
    [{ FAKE_SIGN_IN: 'true', API_HOST: '0.0.0.0' }, 'only for this machine'],
    [
      {
        FAKE_SIGN_IN: 'true',
        DATABASE_URL: 'postgres://me:s3cret@db.invalid/arena',
        ALLOW_REMOTE_DATABASE: 'true',
      },
      'DATABASE_URL is refused',
    ],
  ])('stops the development server with %j', async (env, reason) => {
    const API_PORT = String(await freePort());
    await expect(start({ ...env, API_PORT }, dev)).rejects.toThrow(reason);
  });

  it('is there with the development server, for the game on both names of this machine', async () => {
    const port = await freePort();
    const env = {
      FAKE_SIGN_IN: 'true',
      API_PORT: String(port),
      WEB_PORT: '5999',
      DATABASE_URL: 'postgres://me:s3cret@127.0.0.1:1/arena',
    };
    const { server, output } = await start(env, dev);
    try {
      expect(output).toBe(`API listening on 127.0.0.1, port ${port}, with a fake Google\n`);
      for (const host of ['127.0.0.1:5999', 'localhost:5999']) {
        const location = await new Promise<string>((done, fail) => {
          // `fetch` doesn't let a program choose the Host header.
          const path = '/api/auth/sign-in/google';
          get({ host: '127.0.0.1', port, path, headers: { host } }, (response) => {
            response.resume();
            done(response.headers.location ?? '');
          }).on('error', fail);
        });
        const address = new URL(location);
        expect(address.origin).toBe(`http://localhost:${port}`);
        expect(address.searchParams.get('redirect_uri')).toBe(
          `http://${host}/api/auth/callback/google`,
        );
        const page = await fetch(address);
        expect(page.status).toBe(200);
        // It sends nobody to another site.
        address.searchParams.set('redirect_uri', 'https://evil.example/');
        expect((await fetch(address)).status).toBe(400);
      }
    } finally {
      await stop(server);
    }
  });

  it('is in nothing that is deployed', () => {
    const files = globSync('apps/{api,vercel,web}/src/**/*.{ts,tsx}', { cwd: root });
    expect(files).toContain('apps/api/src/app.ts');
    const using = files.filter((file) =>
      /from '[^']*(?:\/dev\/|fakeGoogle)/.test(readFileSync(resolve(root, file), 'utf8')),
    );
    expect(using).toEqual([]);
  });
});

it('has limits for visitors in everything that is deployed', () => {
  const files = globSync('apps/{api,vercel,web}/{src,dev}/**/*.ts', {
    cwd: root,
    exclude: ['**/*.test.ts'],
  });
  expect(files).toContain('apps/vercel/src/function.ts');
  const setting = files.filter((file) =>
    /visitorLimits(:|,$)/m.test(readFileSync(resolve(root, file), 'utf8')),
  );
  // Only the server that refuses to run for anyone but this machine.
  expect(setting).toEqual(['apps/api/dev/server.ts']);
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
