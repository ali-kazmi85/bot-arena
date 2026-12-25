import { expect, it, vi } from 'vitest';
import { createApp } from './app.ts';
import { createRateLimit } from './rateLimit.ts';
import { VISITOR_LIMITS, visitorOf } from './visitors.ts';

/** What the Node server gives with a request that came from this address. */
const from = (remoteAddress?: string) => ({ incoming: { socket: { remoteAddress } } });

function openApp(perMinute = 3) {
  const now = new Date(0);
  const app = createApp({ clock: () => now, visitorLimits: { open: 2, perMinute } });
  const ask = async (address?: string, path = '/api/leaderboard', init: RequestInit = {}) =>
    app.request(path, init, from(address));
  return { app, ask, now };
}

it.each([
  ['203.0.113.7', '203.0.113.7'],
  ['::ffff:203.0.113.7', '203.0.113.7'],
  ['::FFFF:cb00:7107', '203.0.113.7'],
  ['0:0:0:0:0:ffff:203.0.113.7', '203.0.113.7'],
  ['2001:db8:1:2:3:4:5:6', '2001:db8:1:2'],
  ['2001:0DB8:0001:0002::1', '2001:db8:1:2'],
  ['2001:db8:1:2:ffff:ffff:ffff:ffff', '2001:db8:1:2'],
  ['2001:db8:1:3::1', '2001:db8:1:3'],
  ['2001:db8::1', '2001:db8:0:0'],
  ['2001:db8::', '2001:db8:0:0'],
  ['fe80::1%en0', 'fe80:0:0:0'],
  ['::1', '0:0:0:0'],
  ['::', '0:0:0:0'],
  ['127.0.0.1', '127.0.0.1'],
  ...[
    undefined,
    '',
    ' ',
    'unknown',
    '203.0.113',
    '203.0.113.7.9',
    '203.0.113.007',
    '203.0.113.7:80',
    '[2001:db8::1]',
    '2001:db8::1::2',
    '203.0.113.7, 198.51.100.1',
    '%',
    'été',
    '::ffff:999.0.0.1',
    'x'.repeat(100_000),
  ].map((address) => [address, 'unknown']),
])('takes %j for the visitor %s', (address, visitor) => {
  expect(visitorOf(address)).toBe(visitor);
});

it('takes a /64 of IPv6 for one visitor, however it is written', () => {
  let state = 11;
  const random = (below: number) => (state = (state * 48_271) % 2_147_483_647) % below;
  // Many zeros, which can be left out.
  const group = () => (random(2) === 0 ? 0 : random(65_536));
  const write = (groups: number[]) => {
    const parts = groups.map((value) => {
      const text = value.toString(16).padStart(random(5), '0');
      return random(2) === 0 ? text : text.toUpperCase();
    });
    const start = groups.findIndex((value, index) => value === 0 && groups[index + 1] === 0);
    if (start < 0 || random(3) === 0) return parts.join(':');
    let end = start;
    while (groups[end] === 0) end += 1;
    return `${parts.slice(0, start).join(':')}::${parts.slice(end).join(':')}`;
  };
  for (let index = 0; index < 20_000; index += 1) {
    // Never one that stands for IPv4.
    const network = [0x2000 + random(0x2000), group(), group(), group()];
    const expected = network.map((value) => value.toString(16)).join(':');
    const address = write([...network, group(), group(), group(), group()]);
    expect(visitorOf(address), address).toBe(expected);
  }
});

it('refuses one visitor after so many requests in a minute, and nobody else', async () => {
  const log = vi.spyOn(console, 'error');
  const { ask, now } = openApp();
  // Whatever they ask for counts.
  for (const [path, status] of [
    ['/api/leaderboard', 200],
    ['/api/me', 401],
    ['/api/nope', 404],
  ] as const) {
    expect((await ask('203.0.113.7', path)).status).toBe(status);
  }
  now.setTime(20_500);
  for (const path of ['/api/leaderboard', '/api/me', '/api/nope', '/api/matches/x']) {
    const refused = await ask('203.0.113.7', path);
    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({ error: 'rate-limited' });
    expect(refused.headers.get('retry-after')).toBe('40');
    expect(refused.headers.get('cache-control')).toBe('no-store');
    // Being asked to wait must not sign a player out.
    expect(refused.headers.getSetCookie()).toEqual([]);
  }
  expect((await ask('203.0.113.8')).status).toBe(200);
  expect((await ask('2001:db8::1')).status).toBe(200);
  now.setTime(60_000);
  expect((await ask('203.0.113.7')).status).toBe(200);
  expect(log).not.toHaveBeenCalled();
  log.mockRestore();
});

it('isn’t fooled by a made-up address, another one of the same network, or none', async () => {
  const { ask } = openApp(6);
  const made = (address: string) => ({
    headers: { 'x-forwarded-for': address, 'x-real-ip': address, forwarded: `for=${address}` },
  });
  const visitors: ((index: number) => ReturnType<typeof ask>)[] = [
    (index) => ask('203.0.113.7', '/api/leaderboard', made(`198.51.100.${index}`)),
    (index) => ask(`2001:db8:1:2::${index}`),
    (index) => ask(index % 2 === 0 ? undefined : `made up ${index}`),
  ];
  for (const send of visitors) {
    const statuses = [];
    for (let index = 0; index < 8; index += 1) statuses.push((await send(index)).status);
    expect(statuses).toEqual([200, 200, 200, 200, 200, 200, 429, 429]);
  }
});

it('answers health for ever, and keeps limits without being told', async () => {
  const app = createApp();
  const statuses = new Map<string, number>();
  for (let index = 0; index < VISITOR_LIMITS.perMinute + 1; index += 1) {
    for (const path of ['/api/health', '/api/nope']) {
      const { status } = await app.request(path);
      if (index === VISITOR_LIMITS.perMinute) statuses.set(path, status);
      else expect(status).toBe(path === '/api/nope' ? 404 : 200);
    }
  }
  expect([...statuses]).toEqual([
    ['/api/health', 200],
    ['/api/nope', 429],
  ]);
});

it('leads a page load back to the game, since nobody would read an error there', async () => {
  const { ask } = openApp(0);
  for (const [query, place] of [
    ['?returnTo=%2Fworkshop%3Fbot%3Dhunter', '/workshop?bot=hunter&signInError=failed'],
    ['', '/?signInError=failed'],
    ['?returnTo=https%3A%2F%2Fevil.example', '/?signInError=failed'],
    ['?returnTo=%2F%2Fevil.example', '/?signInError=failed'],
    ['?returnTo=%2Fapi%2Fme', '/?signInError=failed'],
    ['?returnTo=%2Fa&returnTo=%2Fb', '/?signInError=failed'],
  ] as const) {
    const response = await ask('203.0.113.7', `/api/auth/sign-in/google${query}`);
    expect([response.status, response.headers.get('location')], query).toEqual([302, place]);
  }
  const back = await ask('203.0.113.7', '/api/auth/callback/google?code=x&state=y');
  expect([back.status, back.headers.get('location')]).toEqual([302, '/?signInError=failed']);
  const out = await ask('203.0.113.7', '/api/auth/sign-out', { method: 'POST' });
  expect(out.status).toBe(429);
});

it('forgets everyone rather than remember too many', () => {
  const count = createRateLimit(1, 60, () => new Date(0));
  expect([count('a'), count('a')]).toEqual([undefined, 60]);
  for (let index = 1; index < 100_000; index += 1) count(String(index));
  expect(count('a')).toBe(60);
  expect(count('one more')).toBeUndefined();
  expect(count('a')).toBeUndefined();
});
