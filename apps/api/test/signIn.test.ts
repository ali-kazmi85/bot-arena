import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { apiErrors, meSchema } from '@bot-arena/contracts';
import { sql } from 'drizzle-orm';
import { describe, expect } from 'vitest';
import { answers } from '../dev/fakeGoogle.ts';
import type { Answer } from '../dev/fakeGoogle.ts';
import { createApp } from '../src/app.ts';
import { openDatabase } from '../src/database/client.ts';
import { connect } from './database.ts';
import { explained } from './explained.ts';
import { CALLBACK, signInTest as it, SITE } from './signInTest.ts';
import type { Browser } from './signInTest.ts';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

describe('signing in', () => {
  it('asks Google only for an ID, with PKCE, a state and a nonce', async ({ world }) => {
    const browser = world.browser();
    const [first, second] = [await browser.start(), await browser.start()].map(
      (address) => new URL(address).searchParams,
    );

    expect(Object.fromEntries(first ?? [])).toEqual({
      client_id: 'fake-client',
      response_type: 'code',
      redirect_uri: SITE + CALLBACK,
      scope: 'openid',
      prompt: 'select_account',
      code_challenge_method: 'S256',
      code_challenge: expect.stringMatching(/^[\w-]{43}$/) as string,
      state: expect.stringMatching(/^[\w-]{43}$/) as string,
      nonce: expect.stringMatching(/^[\w-]{43}$/) as string,
    });
    for (const name of ['state', 'nonce', 'code_challenge']) {
      expect(second?.get(name)).not.toBe(first?.get(name));
    }
  });

  it('gives a new player a session, and the same player the same ID later', async ({ world }) => {
    const browser = world.browser();
    expect(await browser.signIn('100', 'normal', '/leaderboard?page=2')).toBe(
      '/leaderboard?page=2',
    );
    const response = await browser.request('/api/me');
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const me = meSchema.parse(await response.json());
    expect(me).toEqual({ id: me.id, name: null, activeVersion: null });

    const elsewhere = world.browser();
    await elsewhere.signIn('100');
    expect(await (await elsewhere.request('/api/me')).json()).toEqual(me);
    const other = world.browser();
    await other.signIn('101');
    expect(await (await other.request('/api/me')).json()).not.toEqual(me);
    expect(world.logged()).toBe('');
  });

  it('sets cookies that only this site can read or send', async ({ world }) => {
    const browser = world.browser();
    const start = await browser.request('/api/auth/sign-in/google');
    expect(start.headers.getSetCookie()).toEqual([
      expect.stringMatching(
        /^__Host-bot-arena-sign-in-[\w-]{43}=\S+; Max-Age=900; Path=\/; HttpOnly; Secure; SameSite=Lax$/,
      ),
    ]);
    const back = browser.answer(start.headers.get('location') ?? '', '1');
    const response = await browser.request(back);
    expect(response.headers.getSetCookie()).toEqual([
      expect.stringMatching(/^__Host-bot-arena-sign-in-[\w-]{43}=; Max-Age=0; /),
      expect.stringMatching(
        /^__Host-bot-arena-session=[\w-]{43}; Max-Age=2592000; Path=\/; HttpOnly; Secure; SameSite=Lax$/,
      ),
      expect.stringMatching(
        /^bot-arena-signed-in=[\da-f-]{36}; Max-Age=2592000; Path=\/; Secure; SameSite=Lax$/,
      ),
    ]);
    // The page can read this one, so it's nothing but a new number for each sign-in.
    const hint = browser.cookies.get('bot-arena-signed-in');
    await browser.signIn('1');
    expect(browser.cookies.get('bot-arena-signed-in')).not.toBe(hint);
  });

  it('works on localhost, without Secure', async ({ world }) => {
    const { options, google } = world;
    options.signIn = { ...google.settingsFor(SITE), siteUrl: 'http://localhost:5173' };
    const response = await world.browser().request('/api/auth/sign-in/google');
    expect(response.headers.getSetCookie()).toEqual([
      expect.stringMatching(
        /^bot-arena-sign-in-[\w-]{43}=\S+; Max-Age=900; Path=\/; HttpOnly; SameSite=Lax$/,
      ),
    ]);
  });

  it('works in two tabs at once, whichever comes back first', async ({ world, database }) => {
    const browser = world.browser();
    const first = await browser.start('/workshop');
    const second = await browser.start('/replays');
    expect(await browser.comeBack(browser.answer(second, '7'))).toBe('/replays');
    expect(await browser.comeBack(browser.answer(first, '7'))).toBe('/workshop');
    expect((await browser.request('/api/me')).status).toBe(200);

    // At the same moment, for someone who is new.
    const tabs = [await browser.start('/workshop'), await browser.start('/replays')];
    const places = await Promise.all(
      tabs.map((tab) => browser.comeBack(browser.answer(tab, 'new'))),
    );
    expect(places).toEqual(['/workshop', '/replays']);
    const count = sql`select count(*)::int as count from players where google_subject = 'new'`;
    expect((await database.db.execute(count)).rows).toEqual([{ count: 1 }]);
  });

  it('remembers a few sign-ins under way, and forgets the oldest', async ({ world }) => {
    const browser = world.browser();
    const starts: string[] = [];
    for (let index = 0; index < 6; index += 1) starts.push(await browser.start(`/${index}`));
    expect(browser.cookies.size).toBe(4);
    const [oldest = '', , kept = ''] = starts;
    expect(await browser.comeBack(browser.answer(oldest, '1'))).toBe('/?signInError=failed');
    expect(await browser.comeBack(browser.answer(kept, '1'))).toBe('/2');
  });
});

describe('an answer that is refused', () => {
  const refused = (Object.keys(answers) as Answer[]).filter(
    (answer) => answer !== 'normal' && answer !== 'cancelled',
  );

  for (const answer of refused) {
    it(`"${answers[answer]}" signs nobody in`, async ({ world, database }) => {
      const browser = world.browser();
      const place = await browser.signIn('666', answer, '/workshop?bot=hunter');

      // With another state, nothing says where this sign-in began.
      const page = answer === 'wrong-state' ? '/?' : '/workshop?bot=hunter&';
      expect(place).toBe(`${page}signInError=failed`);
      expect(browser.token).toBeUndefined();
      const { rows } = await database.db.execute(sql`select id from players`);
      expect(rows).toEqual([]);
      // One line, with a reason and nothing else.
      expect(world.logged()).toMatch(/^Sign-in: failed \([\w :]+\)\.$/);
      expect(world.logged()).not.toMatch(/: unknown/);
      expect(explained(/\((.+)\)/.exec(world.logged())?.[1] ?? '')).toHaveLength(1);
      // A new try works.
      expect(await browser.signIn('666', 'normal', '/workshop')).toBe('/workshop');
      expect(browser.token).toBeDefined();
    });
  }

  it('is one that was used before', async ({ world }) => {
    const browser = world.browser();
    const back = browser.answer(await browser.start('/workshop'), '1');
    const before = new Map(browser.cookies);
    expect(await browser.comeBack(back)).toBe('/workshop');
    const { token } = browser;

    // A reload, or Back. The session stays.
    expect(await browser.comeBack(back)).toBe('/?signInError=failed');
    expect(browser.token).toBe(token);
    expect((await browser.request('/api/me')).status).toBe(200);

    // Even if someone kept the cookies too.
    const thief = world.browser();
    for (const [name, value] of before) thief.cookies.set(name, value);
    expect(await thief.comeBack(back)).toBe('/workshop?signInError=failed');
    expect(thief.token).toBeUndefined();
    expect(world.logged()).toContain('at Google: invalid_grant');
  });

  it('is opened in another browser, so nobody ends up in an attacker’s account', async ({
    world,
  }) => {
    const attacker = world.browser();
    const back = attacker.answer(await attacker.start(), 'attacker');
    const victim = world.browser();
    await victim.start('/workshop');
    expect(await victim.comeBack(back)).toBe('/?signInError=failed');
    expect(victim.token).toBeUndefined();
  });

  it('comes after 15 minutes', async ({ world }) => {
    const browser = world.browser();
    const [late, inTime] = [await browser.start('/workshop'), await browser.start('/replays')];
    const cookies = new Map(browser.cookies);
    world.now.setTime(world.now.getTime() + 15 * MINUTE - 1);
    expect(await browser.comeBack(browser.answer(inTime, '1'))).toBe('/replays');
    world.now.setTime(world.now.getTime() + 1);
    for (const [name, value] of cookies) browser.cookies.set(name, value);
    expect(await browser.comeBack(browser.answer(late, '1'))).toBe('/?signInError=failed');
  });

  it('meets a cookie that was changed', async ({ world }) => {
    const changes: ((value: string) => string)[] = [
      (value) => value.replace(/^./, (first) => (first === 'a' ? 'b' : 'a')),
      (value) => value.replace(/\..*$/, ''),
      () => '',
      () => 'x',
      () => '%E0%A4%A',
      (value) => value + value,
    ];
    for (const change of changes) {
      const browser = world.browser();
      const start = await browser.start('/workshop');
      for (const [name, value] of browser.cookies) browser.cookies.set(name, change(value));
      expect(await browser.comeBack(browser.answer(start, '1'))).toBe('/?signInError=failed');
      expect(browser.token).toBeUndefined();
    }
    // One sign-in's cookie under another one's name.
    const browser = world.browser();
    const [first] = [await browser.start('/workshop'), await browser.start('/replays')];
    const [one, two] = [...browser.cookies.keys()];
    browser.cookies.set(one ?? '', browser.cookies.get(two ?? '') ?? '');
    expect(await browser.comeBack(browser.answer(first, '1'))).toBe('/?signInError=failed');
  });

  it('is not an answer at all', async ({ world }) => {
    const browser = world.browser();
    const state = new URL(await browser.start('/workshop')).searchParams.get('state') ?? '';
    const queries = [
      ...['', '?', '?code=1', '?state=', `?state=${state}&state=${state}&code=1`, '?state=%00'],
      ...[`?state=${'a'.repeat(3000)}&code=1`, '?state=__proto__&code=1', '?state=é&code=%E0%A4%A'],
      ...['?state=../../x&code=1', '?state=a%0d%0aSet-Cookie:x=1&code=1', '?error=evil', '?iss=x'],
    ];
    for (const query of queries) {
      expect(await browser.comeBack(CALLBACK + query), query).toBe('/?signInError=failed');
    }
    // The right state, but no code, or two.
    for (const query of [`?state=${state}`, `?state=${state}&code=1&code=2`]) {
      const place = await browser.comeBack(CALLBACK + query);
      expect(place, query).toMatch(/^\/(workshop)?\?signInError=failed$/);
    }
    expect(browser.token).toBeUndefined();
    expect(world.logged()).not.toMatch(/evil|aaaa|Set-Cookie/);
  });
});

describe('a player who cancels', () => {
  it('comes back to the page, and can try again', async ({ world }) => {
    const browser = world.browser();
    expect(await browser.signIn('1', 'cancelled', '/workshop?script=ab12')).toBe(
      '/workshop?script=ab12&signInError=cancelled',
    );
    expect(await browser.signIn('1', 'cancelled', '/workshop?signInError=cancelled')).toBe(
      '/workshop?signInError=cancelled',
    );
    expect(await browser.signIn('1', 'normal', '/workshop?signInError=cancelled&script=ab12')).toBe(
      '/workshop?script=ab12',
    );
    expect(world.logged()).toBe('');
  });

  it('comes back to the home page if nothing says where from', async ({ world }) => {
    const place = await world.browser().comeBack(`${CALLBACK}?error=access_denied&state=x`);
    expect(place).toBe('/?signInError=cancelled');
  });
});

describe('returnTo', () => {
  it('leads only to a page of this site', async ({ world }) => {
    const browser = world.browser();
    const paths = [
      ...['//evil.example', '/\\evil.example', '\\\\evil.example', 'https://evil.example'],
      ...['/%2f/evil.example', '/%252f%252fevil.example', '/%5cevil.example', '/%255cevil.example'],
      ...['/\t/evil.example', '/\n/evil.example', '/a\r\nSet-Cookie: x=1', '/\0', ' /', '/ ', ''],
      ...['javascript:alert(1)', 'evil.example', '/@evil.example', '/é', '/a#b', '/../x', '/a//b'],
      ...['/api', '/api/', '/api/me', '/API/me', '/api?x=1', '/api/auth/sign-in/google'],
      ...['/api/auth/sign-out', '/api/auth/callback/google?code=1', `/${'a'.repeat(200)}`],
      ...[`/?x=${'a'.repeat(100_000)}`],
    ];
    for (const path of paths) {
      const response = await browser.request(
        `/api/auth/sign-in/google?returnTo=${encodeURIComponent(path)}`,
      );
      expect(response.status, path).toBe(400);
      expect(apiErrors['invalid-request'].body.parse(await response.json())).toEqual({
        error: 'invalid-request',
        issues: [{ part: 'query', path: ['returnTo'], problem: 'invalid' }],
      });
      expect(response.headers.getSetCookie(), path).toEqual([]);
    }
    for (const path of ['/apiary', '/workshop/api', `/${'a'.repeat(199)}`, '/']) {
      expect(await browser.signIn('1', 'normal', path)).toBe(path);
    }
  });

  it('is refused if it is there twice, or beside something unknown', async ({ world }) => {
    for (const query of [
      'returnTo=/a&returnTo=/b',
      'returnTo=/a&returnTo=//evil.example',
      'returnTo[]=/a',
      'returnTo=/a&next=//evil.example',
      'returnto=/a',
    ]) {
      const response = await world.browser().request(`/api/auth/sign-in/google?${query}`);
      expect(response.status, query).toBe(400);
    }
  });
});

describe('a sign-in that another site starts', () => {
  it('goes nowhere', async ({ world }) => {
    for (const site of ['cross-site', 'same-site']) {
      const browser = world.browser();
      const response = await browser.request('/api/auth/sign-in/google?returnTo=/workshop', {
        headers: { 'sec-fetch-site': site },
      });
      expect(response.headers.get('location')).toBe('/workshop?signInError=failed');
      expect(browser.cookies.size).toBe(0);
    }
    // Typed, or from a browser that doesn't say.
    const typed = await world
      .browser()
      .request('/api/auth/sign-in/google', { headers: { 'sec-fetch-site': 'none' } });
    expect(typed.headers.get('location')).toContain('/fake/authorize');
  });
});

describe('a session', () => {
  it('is stored as a hash, and changes with every sign-in', async ({ world, database }) => {
    const browser = world.browser();
    await browser.signIn('1');
    const first = browser.token ?? '';
    await browser.signIn('1');
    const second = browser.token ?? '';

    expect(second).not.toBe(first);
    const { rows } = await database.db.execute(
      sql`select token_hash = encode(sha256(convert_to(${second}, 'UTF8')), 'hex') as hashed from sessions`,
    );
    // The first one ended with the second sign-in.
    expect(rows).toEqual([{ hashed: true }]);
    browser.cookies.set('__Host-bot-arena-session', first);
    expect((await browser.request('/api/me')).status).toBe(401);
  });

  it('ends after 30 days on the server, whatever the browser says', async ({ world }) => {
    const browser = world.browser();
    await browser.signIn('1');
    const cookies = new Map(browser.cookies);
    world.now.setTime(world.now.getTime() + 30 * DAY - 1);
    expect((await browser.request('/api/me')).status).toBe(200);
    world.now.setTime(world.now.getTime() + 1);
    const response = await browser.request('/api/me');
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: 'signed-out' });
    expect(browser.cookies).toEqual(cookies);
    expect((await browser.setName('nightshift')).status).toBe(401);
  });

  it('is removed once it’s over, when anyone signs in', async ({ world, database }) => {
    await world.browser().signIn('1');
    await world.browser().signIn('2');
    world.now.setTime(world.now.getTime() + 15 * DAY);
    await world.browser().signIn('3');
    world.now.setTime(world.now.getTime() + 15 * DAY);
    await world.browser().signIn('4');
    const { rows } = await database.db.execute(
      sql`select google_subject as id from sessions join players on players.id = player_id order by 1`,
    );
    expect(rows).toEqual([{ id: '3' }, { id: '4' }]);
  });

  it('ends in the database when the player signs out, only in that browser', async ({ world }) => {
    const [here, elsewhere] = [world.browser(), world.browser()];
    await here.signIn('1');
    await elsewhere.signIn('1');

    const response = await here.signOut();
    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');
    expect((await here.request('/api/me')).status).toBe(401);
    expect((await elsewhere.request('/api/me')).status).toBe(200);
    // Again, and by someone who never signed in.
    expect((await here.signOut()).status).toBe(204);
    expect((await world.browser().signOut()).status).toBe(204);
  });

  it('that is over never takes the cookies of a newer one', async ({ world, database }) => {
    const requests: Record<string, (browser: Browser) => Promise<Response>> = {
      'who it is': (browser) => browser.request('/api/me'),
      'a new name': (browser) => browser.setName('nightshift'),
      'signing out': (browser) => browser.signOut(),
      'a version': (browser) => browser.request(`/api/versions/${randomUUID()}`),
      'a submission': (browser) => browser.request('/api/versions', { method: 'POST' }),
    };
    for (const [name, request] of Object.entries(requests)) {
      const browser = world.browser();
      await browser.signIn('1');
      // The same browser, but its answers come later than the new sign-in.
      const late = world.browser();
      for (const [cookie, value] of browser.cookies) late.cookies.set(cookie, value);
      await browser.signIn('2');
      const response = await request(late);
      expect(response.status, name).toBe(name === 'signing out' ? 204 : 401);
      expect(response.headers.getSetCookie(), name).toEqual([]);
      // Whatever was asked with the old token, the new session goes on.
      expect((await browser.request('/api/me')).status, name).toBe(200);
      const count = sql`select count(*)::int as count from sessions where token_hash =
        encode(sha256(convert_to(${late.token ?? ''}, 'UTF8')), 'hex')`;
      expect((await database.db.execute(count)).rows, name).toEqual([{ count: 0 }]);
    }
  });

  it('is nobody’s if the cookie was changed', async ({ world, database }) => {
    const browser = world.browser();
    await browser.signIn('1');
    const token = browser.token ?? '';
    const { rows } = await database.db.execute<{ hash: string }>(
      sql`select token_hash as hash from sessions`,
    );
    const values = [
      ...['', 'x', token.slice(1), `${token}a`, token.toUpperCase(), rows[0]?.hash ?? ''],
      ...["' or 1=1 --", '%00', '%E0%A4%A', 'a'.repeat(3000)],
    ];
    for (const value of values) {
      browser.cookies.set('__Host-bot-arena-session', value);
      expect((await browser.request('/api/me')).status, value).toBe(401);
    }
    expect(world.logged()).toBe('');
  });
});

describe('when something is down', () => {
  it('Google can’t be reached at the start, and then can', async ({ world }) => {
    const { port } = world.server.address() as AddressInfo;
    world.server.closeAllConnections();
    await once(world.server.close(), 'close');
    // One app, because it remembers what it learned about Google.
    const app = createApp(world.options);
    const start = async () => {
      const response = await app.request(`${SITE}/api/auth/sign-in/google?returnTo=/workshop`);
      return response.headers.get('location');
    };
    expect(await start()).toBe('/workshop?signInError=failed');
    expect(world.logged()).toBe('Sign-in: failed (at Google: ECONNREFUSED).');

    await once(world.server.listen(port, '127.0.0.1'), 'listening');
    expect(await start()).toContain('/fake/authorize?');
  });

  it('Google stops before the player comes back', async ({ world }) => {
    const browser = world.browser();
    const back = browser.answer(await browser.start('/workshop'), '1');
    world.server.closeAllConnections();
    await once(world.server.close(), 'close');
    expect(await browser.comeBack(back)).toBe('/workshop?signInError=failed');
    expect(world.logged()).toMatch(/^Sign-in: failed \(at Google: \w+\)\.$/);
  });

  it('Google never answers, for five seconds', async ({ world }) => {
    const silent = createServer((socket) => socket.on('error', () => undefined));
    await once(silent.listen(0, '127.0.0.1'), 'listening');
    const { port } = silent.address() as AddressInfo;
    const right = world.google.settingsFor(SITE);
    world.options.signIn = {
      ...right,
      issuer: { ...right.issuer, url: `http://127.0.0.1:${port}/fake` },
    };
    expect(await world.browser().start('/workshop')).toBe('/workshop?signInError=failed');
    expect(world.logged()).toMatch(/^Sign-in: failed \(at Google: \w*TIMEOUT\w*\)\.$/);
    silent.close();
  });

  it('the database can’t be reached', async ({ world }) => {
    const browser = world.browser();
    await browser.signIn('1');
    const signedIn = new Map(browser.cookies);
    const back = browser.answer(await browser.start('/workshop'), '2');
    const { options } = world;
    const up = options.database;
    const down = openDatabase('postgres://me:s3cret@127.0.0.1:1/arena');
    options.database = down;

    expect(await browser.comeBack(back)).toBe('/workshop?signInError=failed');
    const requests = [
      await browser.request('/api/me'),
      await browser.setName('nightshift'),
      await browser.signOut(),
    ];
    for (const response of requests) {
      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ error: 'internal' });
      expect(response.headers.get('cache-control')).toBe('no-store');
    }
    // Still signed in, so signing out can be tried again.
    expect(browser.cookies).toEqual(signedIn);
    // A visitor needs no database to be told that nobody is signed in.
    expect((await world.browser().request('/api/me')).status).toBe(401);
    expect(world.logged()).toBe(
      [
        'Sign-in: failed (here: ECONNREFUSED).',
        'API: GET /api/me failed (ECONNREFUSED).',
        'API: PUT /api/me/name failed (ECONNREFUSED).',
        'API: POST /api/auth/sign-out failed (ECONNREFUSED).',
      ].join('\n'),
    );
    options.database = up;
    expect((await browser.signOut()).status).toBe(204);
    await down.close();
  });

  it('there is no database, or no settings', async ({ world }) => {
    const { options } = world;
    for (const without of [{ database: undefined }, { signIn: undefined }, { signIn: 'invalid' }]) {
      world.options = { ...options, ...without } as typeof options;
      const browser = world.browser();
      expect(await browser.start('/workshop')).toBe('/workshop?signInError=failed');
      expect(await browser.comeBack(`${CALLBACK}?code=1&state=1`)).toBe('/?signInError=failed');
      expect((await browser.start('//evil.example')) === '').toBe(true);
      expect((await browser.request('/api/me')).status).toBe(401);
      expect((await browser.setName('nightshift')).status).toBe(401);
      expect((await browser.signOut()).status).toBe(204);
    }
  });
});

it('keeps and logs no email address, name or secret', async ({ world, database }) => {
  const browser = world.browser();
  await browser.signIn('123456789', 'normal', '/workshop');
  await browser.setName('nightshift');
  for (const answer of Object.keys(answers) as Answer[]) await browser.signIn('123456789', answer);
  // A failed query, whose message would have the values in it.
  await database.db.execute(sql`alter table sessions rename to gone`);
  await expect(browser.signIn('123456789')).rejects.toThrow('Signing in failed (302, back to /?');
  await browser.request('/api/me');
  await browser.signOut();
  await database.db.execute(sql`alter table gone rename to sessions`);

  expect(world.logged()).toContain('API: GET /api/me failed (42P01).');
  expect(world.logged()).not.toMatch(/mail|Real Name|123456789|nightshift|[?&]|[\w-]{36,}/);
  const client = await connect(database.url);
  try {
    const { rows: tables } = await client.query<{ name: string }>(
      `select quote_ident(tablename) as name from pg_tables where schemaname = 'public'`,
    );
    expect(tables.length).toBeGreaterThan(4);
    for (const { name } of tables) {
      const { rows } = await client.query(`select * from ${name}`);
      expect(JSON.stringify(rows), name).not.toMatch(/mail|Real Name/);
      if (name !== 'sessions') continue;
      expect(rows.length).toBeGreaterThan(0);
      expect(JSON.stringify(rows)).not.toContain(browser.token);
    }
  } finally {
    await client.end();
  }
});
