// The server says "signed out" only if it has checked. A page that hears it forgets the sign-in, so
// a wrong one would leave a session that works and that its player can't end.
import { randomUUID } from 'node:crypto';
import { endpoints } from '@bot-arena/contracts';
import { sql } from 'drizzle-orm';
import { expect } from 'vitest';
import { createApp } from '../src/app.ts';
import type { AppOptions } from '../src/app.ts';
import { openDatabase } from '../src/database/client.ts';
import type { TestDatabase } from './databaseTest.ts';
import { updateDatabase } from '../src/database/migrations.ts';
import { withProxy } from './databaseProxy.ts';
import { work } from './matchesTest.ts';
import { signInTest as it } from './signInTest.ts';
import type { Browser, World } from './signInTest.ts';
import { join, stored, submission, submit } from './versionsTest.ts';

const SECURE = '__Host-bot-arena-session';
const json = (body: unknown) => ({
  body: JSON.stringify(body),
  headers: { 'content-type': 'application/json' },
});

/** Every endpoint that can say that nobody is signed in, as a player who owns it all asks. */
async function prepare(world: World, database: TestDatabase) {
  await updateDatabase(database.url);
  const owner = await join(world, '1');
  await submit(owner);
  await work(world);
  const [version] = await stored(database.db);
  const { rows } = await database.db.execute<{ id: string; bot: string }>(
    sql`select id, player_bot as bot from matches order by id limit 1`,
  );
  const requests: Record<string, [string, RequestInit?]> = {
    signOut: ['/api/auth/sign-out', { method: 'POST' }],
    getMe: ['/api/me'],
    setName: ['/api/me/name', { method: 'PUT', ...json({ name: 'nightshift' }) }],
    submitVersion: ['/api/versions', { method: 'POST', ...json(submission) }],
    getVersion: [`/api/versions/${version?.id}`],
    retryRanking: [`/api/versions/${version?.id}/retry`, { method: 'POST' }],
    getTrace: [`/api/matches/${rows[0]?.id}/trace?bot=${rows[0]?.bot}`],
  };
  const all = async (browser: Browser) => {
    const answers = Object.entries(requests).map(async ([name, [path, init]]) => {
      const response = await browser.request(path, init);
      const text = await response.text();
      expect(response.headers.getSetCookie(), name).toEqual([]);
      const { error } = (response.ok ? {} : JSON.parse(text)) as { error?: string };
      return [name, error ? `${response.status} ${error}` : `${response.status}`];
    });
    return Object.fromEntries(await Promise.all(answers)) as Record<string, string>;
  };
  const withToken = (token: string, name = SECURE) => {
    const browser = world.browser();
    browser.cookies.set(name, token);
    return browser;
  };
  return { owner, requests, all, withToken };
}

const everywhere = (answer: string, but: Record<string, string>) => ({
  ...Object.fromEntries(
    ['getMe', 'setName', 'submitVersion', 'getVersion', 'retryRanking', 'getTrace'].map((name) => [
      name,
      answer,
    ]),
  ),
  ...but,
});
const signedOut = everywhere('401 signed-out', { signOut: '204' });
const unsure = everywhere('500 internal', { signOut: '500 internal' });

it('every endpoint that can say so is asked below', async ({ world, database }) => {
  const { requests } = await prepare(world, database);
  const names = Object.entries(endpoints)
    .filter(([, { errors }]) => (errors as readonly string[]).includes('signed-out'))
    .map(([name]) => name);
  expect(Object.keys(requests).toSorted()).toEqual([...names, 'signOut'].toSorted());
});

it('without a session, or with one that is over, it says so', async ({ world, database }) => {
  const { owner, all, withToken } = await prepare(world, database);
  expect(await all(world.browser())).toEqual(signedOut);
  expect(await all(withToken('unknown'))).toEqual(signedOut);
  const old = owner.token ?? '';
  world.now.setTime(world.now.getTime() + 31 * 24 * 60 * 60_000);
  expect(await all(withToken(old))).toEqual(signedOut);
});

it('on this machine, a cookie left over from a build with HTTPS is in nobody’s way', async ({
  world,
  database,
}) => {
  const { owner } = await prepare(world, database);
  const token = owner.token ?? '';
  const signIn = world.google.settingsFor('http://localhost:4173');
  const app = createApp({ ...world.options, signIn });
  for (const site of ['http://localhost:4173', 'http://127.0.0.1:4173']) {
    const ask = async (path: string, method: string, cookie: string) =>
      (
        await app.request(site + path, {
          method,
          headers: { cookie, 'sec-fetch-site': 'same-origin' },
        })
      ).status;
    const leftOver = `${SECURE}=${randomUUID()}`;
    const both = `${leftOver}; bot-arena-session=${token}`;
    expect(await ask('/api/me', 'GET', leftOver)).toBe(401);
    expect(await ask('/api/auth/sign-out', 'POST', leftOver)).toBe(204);
    expect(await ask('/api/me', 'GET', both)).toBe(200);
  }
});

it('while it can’t check, it doesn’t say so, and the session is still there to be ended', async ({
  world,
  database,
}) => {
  const { owner, all, withToken } = await prepare(world, database);
  const right = world.options;
  const token = owner.token ?? '';
  const me = await (await owner.request('/api/me')).text();

  const expectOutage = async (
    name: string,
    options: Partial<AppOptions>,
    /** A trace's match is looked up first, for everyone. */
    trace: { visitor: string; player: string },
  ) => {
    world.options = { ...right, ...options };
    const players = {
      valid: withToken(token),
      unknown: withToken(randomUUID()),
      // The address that decides the cookie's name can be what is missing. With the right settings,
      // a cookie without the prefix isn't this site's.
      ...(!options.database &&
        typeof options.signIn !== 'object' && { plain: withToken(token, 'bot-arena-session') }),
    };
    // Together, because a silent database takes seconds each time.
    const [visitor, ...others] = await Promise.all(
      [world.browser(), ...Object.values(players)].map(all),
    );
    expect(visitor, `${name}, a visitor`).toEqual({ ...signedOut, getTrace: trace.visitor });
    for (const [index, who] of Object.keys(players).entries()) {
      expect(others[index], `${name}, ${who}`).toEqual({ ...unsure, getTrace: trace.player });
    }
    world.options = right;
    const after = await owner.request('/api/me');
    expect(after.status, name).toBe(200);
    expect(await after.text(), name).toBe(me);
  };

  const checked = { visitor: '401 signed-out', player: '500 internal' };
  await expectOutage('no settings', { signIn: undefined }, checked);
  await expectOutage('wrong settings', { signIn: 'invalid' }, checked);
  // The settings pass, but aren't this site's.
  const local = world.google.settingsFor('http://localhost:4173');
  await expectOutage('the address of this machine', { signIn: local }, checked);
  const nothing = { visitor: '404 not-found', player: '404 not-found' };
  await expectOutage('no database', { database: undefined }, nothing);

  const failed = { visitor: '500 internal', player: '500 internal' };
  const down = openDatabase('postgres://me:s3cret@127.0.0.1:1/arena');
  await expectOutage('a database that is down', { database: down }, failed);
  await down.close();
  // It takes connections, and then never says a word.
  await withProxy(database.url, { silentFrom: () => true }, async (url) => {
    const silent = openDatabase(url.href);
    await expectOutage('a silent database', { database: silent }, failed);
    await silent.close();
  });

  expect((await owner.signOut()).status).toBe(204);
  expect(await all(owner)).toEqual(signedOut);
});
