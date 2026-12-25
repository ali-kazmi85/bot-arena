// Runs the build command from vercel.json, without Vercel's tools or an account.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { cpSync, existsSync, globSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, get } from 'node:http';
import type { RequestListener, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { updateDatabase } from '../../api/src/database/migrations.ts';
import { VISITOR_LIMITS } from '../../api/src/visitors.ts';
import { connect, postgres, withDatabase } from '../../api/test/database.ts';
import { askFromMadeUpAddresses } from '../../api/test/madeUpAddresses.ts';
import { serveBuild } from '../src/serve.ts';

const root = resolve(import.meta.dirname, '../../..');
const commit = 'fa1eade47b73733d6312d5abfad33ce9e4068081';
const temporary = mkdtempSync(join(tmpdir(), 'bot-arena-build-'));
afterAll(() => {
  rmSync(temporary, { recursive: true, force: true });
});

const { buildCommand } = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8')) as {
  buildCommand: string;
};

/** Runs the command with `args`, and with no variables but PATH, HOME and `env`. */
async function build(args: string, env: Record<string, string> = {}) {
  const { PATH = '', HOME = '' } = process.env;
  const child = spawn(`${buildCommand} ${args}`, {
    cwd: root,
    shell: true,
    env: { PATH, HOME, ...env },
  });
  let log = '';
  child.stdout.on('data', (chunk: Buffer) => (log += chunk.toString()));
  child.stderr.on('data', (chunk: Buffer) => (log += chunk.toString()));
  const [code] = (await once(child, 'close')) as [number | null];
  return { code, log };
}

const files = (folder: string) =>
  globSync('**/*.{html,js,mjs,json}', { cwd: folder }).map((name) =>
    readFileSync(join(folder, name), 'latin1'),
  );

const url = 'postgres://owner:s3cret@127.0.0.1:1/arena-db';

describe('a build served on this machine', () => {
  let server: Server;
  let address: string;

  beforeAll(async () => {
    const folder = join(temporary, 'served');
    const { code, log } = await build(`"${folder}"`);
    expect(code, log).toBe(0);
    // Vercel sets this where the function runs.
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', commit);
    // As in a preview, whatever this run has.
    vi.stubEnv('DATABASE_URL', undefined);
    try {
      server = await serveBuild(folder, 0);
    } finally {
      vi.unstubAllEnvs();
    }
    address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 60_000);

  afterAll(async () => {
    await once(server.close(), 'close');
  });

  it('answers / with the web app and all its files', async () => {
    const response = await fetch(address);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/html');

    const page = await response.text();
    const linked = [...page.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map(([, path]) => path ?? '');
    expect(linked.some((path) => path.endsWith('.js'))).toBe(true);
    expect(linked.some((path) => path.endsWith('.css'))).toBe(true);
    for (const path of linked) {
      const file = await fetch(address + path);
      expect(file.status, path).toBe(200);
      expect(file.headers.get('content-type'), path).not.toContain('text/html');
      await file.arrayBuffer();
    }
  });

  it('asks for the Node version that this project uses', () => {
    const config: unknown = JSON.parse(
      readFileSync(join(temporary, 'served/functions/api.func/.vc-config.json'), 'utf8'),
    );
    const { engines } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
      engines: { node: string };
    };
    const version = readFileSync(join(root, '.nvmrc'), 'utf8').trim();

    expect(config).toMatchObject({ runtime: `nodejs${version}.x`, launcherType: 'Nodejs' });
    // Vercel builds with the newest version this allows.
    expect(engines.node).toBe(`${version}.x`);
  });

  it('answers /api/health with the deployed commit', async () => {
    const response = await fetch(`${address}/api/health`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      status: 'ok',
      commit,
      database: 'not-configured',
      signIn: 'not-configured',
    });
  });

  it.each([
    '/workshop?bot=hunter&editor=blocks',
    '/workshop/',
    '/no/such/page',
    '/apiary',
    '/%E5%90%8D',
    '/..%2f..%2fpackage.json',
  ])('answers the page address %s with the web app', async (path) => {
    const [page, home] = await Promise.all([fetch(address + path), fetch(address)]);

    expect(page.status).toBe(200);
    expect(page.headers.get('content-type')).toContain('text/html');
    expect(await page.text()).toBe(await home.text());
  });

  it.each(['/api', '/api/', '/api/nope?x=1', '/api/index.html', '/api/a/b', '/API/nope'])(
    'answers %s with a JSON 404',
    async (path) => {
      const response = await fetch(address + path);

      expect(response.status).toBe(404);
      expect(response.headers.get('content-type')).toBe('application/json');
      expect(await response.json()).toEqual({ error: 'not-found' });
    },
  );

  it.each([
    ['sprites.svg', 'image/svg+xml'],
    ['handclosed.cur', 'image/x-icon'],
  ])('answers the picture %s with its type, or a browser wouldn’t show it', async (name, type) => {
    const response = await fetch(`${address}/blockly/${name}`);
    expect(response.headers.get('content-type')).toBe(type);
  });

  it('has the sounds of the game, but not the page where a developer compares them', async () => {
    const web = join(temporary, 'served/static');
    const all = globSync('**/*', { cwd: web });
    expect(all.filter((name) => /(^|\/)dev(\/|$)|sounds/.test(name))).toEqual([]);
    // What plays them is in a file of its own, which a replay needs only once sound is on.
    const playing = all.filter(
      (name) =>
        name.endsWith('.js') && readFileSync(join(web, name), 'utf8').includes('copyToChannel'),
    );
    expect(playing).toEqual([expect.stringMatching(/^assets\/mixer-[^/]*\.js$/)]);
    // Words of the page and of a version that only it has.
    expect(files(web).join('\n')).not.toMatch(/Compare the sounds|A gliding rise/);
    const [page, home] = await Promise.all([fetch(`${address}/dev/sounds.html`), fetch(address)]);
    // The game's own "Page not found", as for any address that isn't there.
    expect(await page.text()).toBe(await home.text());
  });

  it("doesn't answer a missing script with a page", async () => {
    const response = await fetch(`${address}/assets/index-old.js`);

    expect(response.status).toBe(404);
    await response.arrayBuffer();
  });
});

/** Serves a copy of the build above, since a module reads its variables only once. */
async function serveWith(name: string, env: Record<string, string>) {
  const folder = join(temporary, name);
  cpSync(join(temporary, 'served'), folder, { recursive: true });
  for (const [variable, value] of Object.entries(env)) vi.stubEnv(variable, value);
  return serveBuild(folder, 0).finally(() => {
    vi.unstubAllEnvs();
  });
}

describe('the API of a build that has a database', () => {
  async function health(name: string, address: string) {
    const server = await serveWith(name, { DATABASE_URL: address });
    try {
      const { port } = server.address() as AddressInfo;
      const response = await fetch(`http://127.0.0.1:${port}/api/health`);
      return { status: response.status, body: await response.json() };
    } finally {
      await once(server.close(), 'close');
    }
  }

  it.skipIf(postgres === undefined)('reaches it', async () => {
    expect(await health('reachable', postgres ?? '')).toEqual({
      status: 200,
      body: { status: 'ok', commit: null, database: 'ok', signIn: 'not-configured' },
    });
  });

  it('accepts a hosted address, and says that it is unreachable without repeating it', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(await health('hosted', 'postgres://owner:s3cret@db-host.invalid/arena-db')).toEqual({
      status: 503,
      body: {
        status: 'unavailable',
        commit: null,
        database: 'unreachable',
        signIn: 'not-configured',
      },
    });
    expect(log.mock.calls).toEqual([['Database: unreachable (ENOTFOUND).']]);
    log.mockRestore();
  });
});

const settings = {
  GOOGLE_CLIENT_ID: '1234-abc.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 's3cret',
  SITE_URL: 'https://arena.example',
};

describe('the limits for visitors in a build', () => {
  /** The function alone, given its requests as Vercel does. */
  async function startFunction(name: string) {
    const folder = join(temporary, name);
    cpSync(join(temporary, 'served/functions/api.func'), folder, { recursive: true });
    vi.stubEnv('DATABASE_URL', undefined);
    try {
      const url = pathToFileURL(join(folder, 'index.mjs')).href;
      const { default: listener } = (await import(url)) as { default: RequestListener };
      const started = createServer(listener).listen(0, '127.0.0.1');
      await once(started, 'listening');
      return started;
    } finally {
      vi.unstubAllEnvs();
    }
  }
  const addressOf = (server: Server) =>
    `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  it('are for the address that Vercel gives, and not for one that a client adds', async () => {
    const server = await startFunction('visitors');
    const statusFor = (forwarded: string | string[] | undefined) =>
      new Promise<number | undefined>((done, fail) => {
        // Unlike `fetch`, this can send a header twice.
        const headers = forwarded === undefined ? {} : { 'x-forwarded-for': forwarded };
        get(`${addressOf(server)}/api/nope`, { headers }, (response) => {
          response.resume();
          response.on('end', () => {
            done(response.statusCode);
          });
        }).on('error', fail);
      });
    try {
      for (let index = 0; index < VISITOR_LIMITS.perMinute; index += 1) {
        const madeUp = `198.51.100.${index % 250}`;
        const address = '203.0.113.7';
        const sent = [address, `${madeUp}, ${address}`, [madeUp, address]][index % 3];
        expect(await statusFor(sent)).toBe(404);
      }
      for (const sent of ['203.0.113.7', '192.0.2.1,203.0.113.7', ['192.0.2.1', '203.0.113.7']])
        expect(await statusFor(sent)).toBe(429);
      // Others, although all of them come over the same connection from Vercel.
      for (const sent of ['198.51.100.1', '2001:db8::1', '203.0.113.7, 192.0.2.1', undefined])
        expect(await statusFor(sent)).toBe(404);
    } finally {
      server.closeAllConnections();
      await once(server.close(), 'close');
    }
  });

  it('can’t be avoided with made-up headers, and health stays open', async () => {
    const server = await serveWith('made-up', {});
    try {
      const statuses = await askFromMadeUpAddresses(addressOf(server));
      expect(statuses).toEqual([...Array<number>(VISITOR_LIMITS.perMinute).fill(404), 429, 429]);
      expect((await fetch(`${addressOf(server)}/api/health`)).status).toBe(200);
    } finally {
      await once(server.close(), 'close');
    }
  });
});

describe('signing in to a build', () => {
  it('is set up by three variables, and health repeats none of them', async () => {
    const server = await serveWith('google', settings);
    try {
      const { port } = server.address() as AddressInfo;
      const text = await (await fetch(`http://127.0.0.1:${port}/api/health`)).text();
      expect(JSON.parse(text)).toMatchObject({ status: 'ok', signIn: 'configured' });
      expect(text).not.toMatch(/1234|s3cret|arena/);
    } finally {
      await once(server.close(), 'close');
    }
  });

  it('has no fake Google in it, and refuses to start if one is asked for', async () => {
    const api = join(temporary, 'served/functions/api.func');
    expect(files(api).join('\n')).toContain('https://accounts.google.com');
    expect(files(api).join('\n')).not.toMatch(/Fake Google|fake-client|fake-secret/);

    for (const [index, env] of [
      { FAKE_SIGN_IN: 'true' },
      { ...settings, FAKE_SIGN_IN: 'true' },
      { VERCEL: '1', VERCEL_ENV: 'preview', FAKE_SIGN_IN: '1' },
    ].entries()) {
      await expect(serveWith(`fake-${index}`, env)).rejects.toThrow('FAKE_SIGN_IN is set');
    }
  });

  it.each(['production', 'preview'])('fails a %s build with the fake one', async (target) => {
    const folder = join(temporary, `fake-${target}`);
    const env = { VERCEL: '1', VERCEL_ENV: target, FAKE_SIGN_IN: 'true' };
    const { code, log } = await build(`"${folder}"`, env);
    expect(code).toBe(1);
    expect(log).toContain('FAKE_SIGN_IN is set');
    expect(existsSync(folder)).toBe(false);
  });
});

describe('ranking in a build', () => {
  it('gives Vercel the work that goes on after the response', () => {
    const { runtime, maxDuration } = JSON.parse(
      readFileSync(join(temporary, 'served/functions/api.func/.vc-config.json'), 'utf8'),
    ) as Record<string, unknown>;
    expect({ runtime, maxDuration }).toEqual({ runtime: 'nodejs24.x', maxDuration: 300 });
  });

  it.skipIf(postgres === undefined)('ranks a submission with it', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const waiting: Promise<unknown>[] = [];
    // What Vercel gives a function, as its package `@vercel/functions` reads it.
    vi.stubGlobal(Symbol.for('@vercel/request-context'), {
      get: () => ({ waitUntil: (work: Promise<unknown>) => waiting.push(work) }),
    });
    await withDatabase(async (database) => {
      await updateDatabase(database);
      const client = await connect(database);
      const server = await serveWith('ranking', { ...settings, DATABASE_URL: database });
      try {
        const token = 'a-token';
        const hash = createHash('sha256').update(token).digest('hex');
        await client.query(
          `with player as (insert into players (google_subject, name) values ('1', 'nightshift') returning id)
           insert into sessions (token_hash, player_id, expires_at)
           select '${hash}', id, now() + interval '1 day' from player`,
        );
        const { port } = server.address() as AddressInfo;
        const cookie = `__Host-bot-arena-session=${token}`;
        const submit = await fetch(`http://127.0.0.1:${port}/api/versions`, {
          method: 'POST',
          headers: { cookie, 'content-type': 'application/json' },
          body: '{"botName":"Mine","script":{"astVersion":1,"body":[{"id":1,"type":"shoot"}]}}',
        });
        expect(submit.status).toBe(201);
        expect(waiting).toHaveLength(1);
        await Promise.all(waiting);
        const { rows } = await client.query('select status from ranking_runs');
        expect(rows).toEqual([{ status: 'ranked' }]);
        expect(log.mock.calls).toEqual([]);
      } finally {
        await once(server.close(), 'close');
        await client.end();
      }
    });
    vi.unstubAllGlobals();
    log.mockRestore();
  });
});

describe('the migration step', () => {
  const production = { VERCEL: '1', VERCEL_ENV: 'production' };

  it('is skipped for a preview, even one that has a database address', async () => {
    // Exactly the command Vercel runs, which writes to the folder Vercel reads.
    const folder = join(root, '.vercel/output');
    rmSync(folder, { recursive: true, force: true });
    const { code, log } = await build('', {
      VERCEL: '1',
      VERCEL_ENV: 'preview',
      DATABASE_URL: url,
      DATABASE_URL_UNPOOLED: url,
    });

    // Nothing listens at that address, so a migration would have failed.
    expect(code, log).toBe(0);
    expect(log).toContain('Database migrations: skipped');
    expect(files(folder).length).toBeGreaterThan(3);
    expect(files(folder).filter((text) => text.includes('s3cret'))).toEqual([]);
  }, 60_000);

  it('fails a build that has the address but no system variables', async () => {
    const { code, log } = await build(`"${join(temporary, 'unknown')}"`, {
      DATABASE_URL_UNPOOLED: url,
    });

    expect(code).toBe(1);
    expect(log).toContain('DATABASE_URL_UNPOOLED is set, but VERCEL_ENV is not');
    expect(log).not.toMatch(/s3cret|owner|127\.0\.0\.1|arena-db/);
  }, 60_000);

  it('fails a production build when it fails, without showing the address', async () => {
    const { code, log } = await build(`"${join(temporary, 'failed')}"`, {
      ...production,
      DATABASE_URL_UNPOOLED: url,
    });

    expect(code).toBe(1);
    expect(log).toContain('Database migration failed: ECONNREFUSED');
    expect(log).not.toMatch(/s3cret|owner|127\.0\.0\.1|arena-db/);
  }, 60_000);

  it.skipIf(postgres === undefined)(
    'updates the database in a production build',
    async () => {
      await withDatabase(async (database) => {
        const { code, log } = await build(`"${join(temporary, 'production')}"`, {
          ...production,
          DATABASE_URL_UNPOOLED: database,
        });

        expect(code, log).toBe(0);
        expect(log).toContain('Database migrations: done.');
        const client = await connect(database);
        try {
          const { rows } = await client.query(
            'select name, active from players join versions on player_id = players.id order by 1',
          );
          expect(rows).toEqual(
            ['Charger', 'Hunter', 'Sentry'].map((name) => ({ name, active: true })),
          );
        } finally {
          await client.end();
        }
      });
    },
    60_000,
  );
});
