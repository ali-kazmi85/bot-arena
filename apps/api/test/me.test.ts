import {
  apiErrors,
  builtInNameSchema,
  displayNameSchema,
  MAX_BODY_BYTES,
} from '@bot-arena/contracts';
import { sql } from 'drizzle-orm';
import { describe, expect } from 'vitest';
import { signInTest as it } from './signInTest.ts';
import type { Browser } from './signInTest.ts';

const nameOf = async (browser: Browser) =>
  ((await (await browser.request('/api/me')).json()) as { name: string | null }).name;

describe('setting the display name', () => {
  it('stores it, changes it, and allows one’s own name in other letters', async ({ world }) => {
    const browser = world.browser();
    await browser.signIn('1');
    for (const name of ['nightshift', 'NightShift', 'a-1', '___a___', 'a'.repeat(20), '99x']) {
      const response = await browser.setName(name);
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(await response.json()).toMatchObject({ name, activeVersion: null });
      expect(await nameOf(browser)).toBe(name);
    }
  });

  it('refuses one that isn’t valid, and keeps the old one', async ({ world }) => {
    const browser = world.browser();
    await browser.signIn('1');
    await browser.setName('nightshift');
    const invalid = [
      ...[
        '',
        ' ',
        'ab',
        'a'.repeat(21),
        '12345678901',
        '___',
        'two words',
        ' abc',
        'abc ',
        'abc\n',
      ],
      ...[
        'été',
        'аdmin',
        'ａｂｃ',
        'a\u0301bc',
        'abc\u200b',
        'a.b@c.example',
        '<b>x</b>',
        "x'--",
        '\0ab',
      ],
      ...[null, 1, true, [], ['abc'], { name: 'abc' }],
    ];
    for (const name of invalid) {
      const response = await browser.setName(name);
      expect(response.status, JSON.stringify(name)).toBe(400);
      expect(await response.json()).toEqual({
        error: 'invalid-request',
        issues: [{ part: 'body', path: ['name'], problem: 'invalid' }],
      });
    }
    expect(await nameOf(browser)).toBe('nightshift');
  });

  it('agrees with the contract on names nobody thought of', async ({ world }) => {
    const browser = world.browser();
    await browser.signIn('1');
    // The same names every time.
    let seed = 27;
    const random = (below: number) => (seed = (seed * 48_271) % 2_147_483_647) % below;
    const pieces = ['a', 'Z', '0', '9', '_', '-', ' ', '.', 'é', 'ı', 'K', '\n', '%', "'"];
    let accepted = 0;
    for (let index = 0; index < 400; index += 1) {
      const name = Array.from({ length: random(23) }, () => {
        // Mostly letters that are allowed, or hardly any would be.
        return pieces[random(random(12) === 0 ? pieces.length : 6)];
      }).join('');
      const isValid = displayNameSchema.safeParse(name).success;
      accepted += Number(isValid);
      expect((await browser.setName(name)).status, JSON.stringify(name)).toBe(isValid ? 200 : 400);
    }
    expect(accepted).toBeGreaterThan(50);
    expect(accepted).toBeLessThan(350);
  });

  it('says when it’s taken, in any mix of upper and lower case', async ({ world }) => {
    const [first, second] = [world.browser(), world.browser()];
    await first.signIn('1');
    await second.signIn('2');
    await first.setName('Night-Shift');
    for (const name of ['Night-Shift', 'night-shift', 'NIGHT-SHIFT']) {
      const response = await second.setName(name);
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ error: 'name-taken' });
    }
    expect(await nameOf(second)).toBeNull();
    // Once it's free, anyone can have it.
    await first.setName('dayshift');
    expect((await second.setName('night-shift')).status).toBe(200);
    expect(world.logged()).toBe('');
  });

  it('says when it’s a built-in bot’s', async ({ world }) => {
    const browser = world.browser();
    await browser.signIn('1');
    for (const bot of builtInNameSchema.options) {
      for (const name of [bot, bot.toLowerCase(), bot.toUpperCase()]) {
        const response = await browser.setName(name);
        expect(response.status).toBe(409);
        expect(await response.json()).toEqual({ error: 'name-reserved' });
      }
    }
    expect((await browser.setName('Hunter2')).status).toBe(200);
  });

  it('gives a name that many ask for at once to exactly one', async ({ world }) => {
    const browsers = Array.from({ length: 5 }, () => world.browser());
    for (const [index, browser] of browsers.entries()) await browser.signIn(String(index));
    const statuses = await Promise.all(
      browsers.map(async (browser, index) => {
        const name = index % 2 === 0 ? 'nightshift' : 'NIGHTSHIFT';
        return (await browser.setName(name)).status;
      }),
    );
    expect(statuses.sort()).toEqual([200, 409, 409, 409, 409]);
  });

  it('is for signed-in players', async ({ world }) => {
    const response = await world.browser().setName('nightshift');
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: 'signed-out' });
  });
});

it('refuses a body that isn’t what the contract says', async ({ world }) => {
  const browser = world.browser();
  await browser.signIn('1');
  const put = (body: string | null, type = 'application/json') =>
    browser.request('/api/me/name', { method: 'PUT', body, headers: { 'content-type': type } });
  const valid = JSON.stringify({ name: 'nightshift' });

  for (const [body, type] of [
    ['', undefined],
    ['{', undefined],
    ['name=nightshift', undefined],
    [`${valid}x`, undefined],
    ['[1', undefined],
    [valid, 'text/plain'],
    [valid, 'application/x-www-form-urlencoded'],
    [valid, 'application/jsonp'],
    [valid, ''],
    [null, undefined],
  ] as const) {
    const response = await put(body, type);
    expect(response.status, String(body)).toBe(400);
    expect(await response.json()).toEqual({ error: 'invalid-json' });
  }
  for (const body of ['null', '1', '"nightshift"', '[]', '{}', '{"Name":"nightshift"}']) {
    const response = await put(body);
    expect(response.status, body).toBe(400);
    apiErrors['invalid-request'].body.parse(await response.json());
  }
  for (const field of ['rating', 'id', 'builtIn', 'é', '__proto__']) {
    const response = await put(`{"name":"nightshift","${field}":1}`);
    expect(await response.json(), field).toEqual({
      error: 'invalid-request',
      issues: [{ part: 'body', path: [], problem: 'unexpected-field' }],
    });
  }

  const padded = (size: number) => valid + ' '.repeat(size - valid.length);
  expect((await put(padded(MAX_BODY_BYTES))).status).toBe(200);
  const streamed = new Blob([padded(MAX_BODY_BYTES + 1)]).stream();
  for (const body of [padded(MAX_BODY_BYTES + 1), 'é'.repeat(MAX_BODY_BYTES), streamed]) {
    const response = await browser.request('/api/me/name', {
      method: 'PUT',
      body,
      headers: { 'content-type': 'application/json' },
      duplex: 'half',
    });
    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: 'body-too-large' });
  }
  expect((await put(valid, 'Application/JSON; charset=utf-8')).status).toBe(200);
});

it('tells players about their active bot, and nothing about other bots', async ({
  world,
  database,
}) => {
  const browser = world.browser();
  await browser.signIn('1');
  await world.browser().signIn('2');
  const add = async (subject: string, number: number, active: boolean, status?: string) => {
    const { rows } = await database.db.execute<{ id: string }>(sql`
      insert into versions (player_id, number, bot_name, script, active)
      select id, ${number}, ${`Bot ${number}`}, '{"astVersion":1,"body":[]}', ${active}
      from players where google_subject = ${subject} returning id`);
    const id = rows[0]?.id;
    if (status) {
      await database.db.execute(
        sql`insert into ranking_runs (version_id, status) values (${id}, ${status})`,
      );
    }
    return id;
  };
  const activeVersion = async () =>
    ((await (await browser.request('/api/me')).json()) as { activeVersion: unknown }).activeVersion;

  await add('1', 1, false, 'failed');
  await add('2', 7, true, 'ranking');
  expect(await activeVersion()).toBeNull();
  const id = await add('1', 2, true);
  expect(await activeVersion()).toEqual({ id, number: 2, botName: 'Bot 2', status: 'ranking' });
  await database.db.execute(
    sql`insert into ranking_runs (version_id, status) values (${id}, 'failed')`,
  );
  expect(await activeVersion()).toEqual({ id, number: 2, botName: 'Bot 2', status: 'failed' });
});
