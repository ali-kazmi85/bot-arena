// The limits that the API has for each visitor (`VISITOR_LIMITS`): how much of them normal use
// needs, and what the game says when the server asks to wait before it says who is signed in.
import { expect, test, type Page, type Route } from '@playwright/test';
import { apiExamples } from '../../../packages/contracts/fixtures/index.ts';
import type { Leaderboard, Me, Player, Version } from '../../../packages/contracts/src/index.ts';
import { arena1 } from '../../../packages/contracts/src/index.ts';
import { playMatch } from '../../../packages/engine/src/index.ts';
import { builtInPrograms } from '../../../packages/script/src/index.ts';
import { VISITOR_LIMITS } from '../../api/src/visitors.ts';
import { header, pretendSession, showAgain } from './accounts.ts';
import { KEY, open, store } from './page.ts';

const idOf = (number: number) => `00000000-0000-4000-8000-${number.toString(16).padStart(12, '0')}`;
const main = (page: Page) => page.getByRole('main');
const limited = (seconds: number) => ({
  status: 429,
  headers: { 'retry-after': String(seconds) },
  json: { error: 'rate-limited' },
});

const player: Player = { id: idOf(1), name: 'nightshift', builtIn: false };
const VERSION = idOf(50);
const me: Me = {
  ...{ id: player.id, name: player.name },
  activeVersion: { id: VERSION, number: 1, botName: 'Mine', status: 'ranked' },
};

function versionThat(status: Version['ranking']['status']): Version {
  const found = apiExamples.getVersion.success.find(({ ranking }) => ranking.status === status);
  if (!found) throw new Error('There is no such example');
  return { ...found, id: VERSION };
}

/** A ladder of 5,000 places that the player isn't on, so that looking for them takes longest. */
function boardFor(url: URL): Leaderboard {
  const [page, pageSize] = ['page', 'pageSize'].map((name) => Number(url.searchParams.get(name)));
  const size = pageSize || 10;
  const before = ((page || 1) - 1) * size;
  const entries = Array.from({ length: size }, (_, index) => ({
    rank: before + index + 1,
    player: { id: idOf(1000 + before + index), name: `player_${before + index}`, builtIn: false },
    ...{ rating: 1200, seriesPlayed: 1, winRate: 50, latestMatchId: idOf(100) },
  }));
  return { page: page || 1, pageSize: size, total: 5000, entries };
}

/** Counts what the browser asks of the API, with a server that takes a moment for each answer. */
async function countRequests(page: Page, version: Version) {
  const count = { all: 0, open: 0, most: 0 };
  const scripts = { A: builtInPrograms.hunter, B: builtInPrograms.sentry };
  const { log, traces } = playMatch({ map: arena1, seed: '000004', scripts });
  const sentry = { id: idOf(3), name: 'Sentry', builtIn: true };
  const answerTo = (url: URL): unknown => {
    const { pathname, searchParams } = url;
    if (pathname === '/api/me') return me;
    if (pathname === '/api/leaderboard') return boardFor(url);
    if (pathname.startsWith('/api/versions/')) return version;
    if (!pathname.endsWith('/trace')) {
      const id = pathname.split('/').at(-1);
      return { id, playedAt: '2026-12-22T10:15:00.000Z', players: { A: player, B: sentry }, log };
    }
    if (searchParams.get('bot') === 'B')
      return { builtIn: true, name: 'Sentry', script: scripts.B, trace: traces.B };
    const about = { builtIn: false, versionId: VERSION, versionNumber: 1, botName: 'Mine' };
    return { ...about, script: scripts.A, trace: traces.A };
  };
  await page.route('**/api/**', async (route) => {
    count.all += 1;
    count.open += 1;
    count.most = Math.max(count.most, count.open);
    await new Promise((done) => setTimeout(done, 50));
    // A page that was left doesn't wait for its answers.
    await route.fulfill({ json: answerTo(new URL(route.request().url())) }).catch(() => undefined);
    count.open -= 1;
  });
  await pretendSession(page);
  return count;
}

test('a very busy player needs a small part of what one visitor may ask for', async ({
  page,
  context,
}, testInfo) => {
  const polling = await context.newPage();
  const polled = await countRequests(polling, versionThat('ranking'));
  await open(polling, `/ranked/${VERSION}`);
  await expect(main(polling)).toContainText('Choosing opponents');
  const before = polled.all;
  const seconds = 5;
  await polling.waitForTimeout(seconds * 1_000);
  const perMinute = Math.ceil(((polled.all - before) * 60) / seconds);
  await polling.close();
  expect(perMinute).toBeGreaterThan(20);

  const count = await countRequests(page, versionThat('ranked'));
  const steps: Record<string, number> = {};
  const measure = async (name: string, act: () => Promise<unknown>) => {
    const start = count.all;
    await act();
    steps[name] = count.all - start;
  };
  await measure('ten replays, each a page load', async () => {
    for (let index = 0; index < 10; index += 1) {
      await open(page, `/replays/ranked/${idOf(200 + index)}`);
      await expect(page.getByRole('region', { name: 'Your script this turn' })).toBeVisible();
    }
  });
  await measure('ten pages of the leaderboard', async () => {
    await open(page, '/leaderboard');
    for (let index = 2; index <= 10; index += 1) {
      await page.getByRole('link', { name: 'Next' }).click();
      await expect(main(page)).toContainText(`Places ${index * 10 - 9} to ${index * 10}`);
    }
  });
  await measure('finding one’s place', async () => {
    await page.getByRole('button', { name: 'Find your place' }).click();
    await expect(main(page)).toContainText('Your place couldn’t be found.');
  });
  expect(steps['finding one’s place']).toBe(11);

  // All of that in one minute, while three tabs follow a ranking.
  const total = 3 * perMinute + Object.values(steps).reduce((sum, step) => sum + step, 0);
  const description = JSON.stringify({ perMinute, ...steps, total, most: count.most });
  testInfo.annotations.push({ type: 'requests', description });
  expect(total, description).toBeLessThan(VISITOR_LIMITS.perMinute / 8);
  // The browser itself opens no more than six at once to a server without HTTP/2.
  expect(count.most, description).toBeLessThanOrEqual(VISITOR_LIMITS.open / 10);
});

/** Answers who is signed in with `rate-limited`, until the test calls it. */
async function limitMe(page: Page, seconds: number) {
  const state = { isLimited: true, asked: 0 };
  await page.route('**/api/me', (route) => {
    state.asked += 1;
    return route.fulfill(state.isLimited ? limited(seconds) : { json: me });
  });
  await pretendSession(page);
  return state;
}

test('a player who has to wait never looks signed out, and comes by themselves', async ({
  page,
}) => {
  await store(page, {
    a: JSON.stringify({
      ...{ format: 1, name: 'Mine' },
      content: { type: 'text', text: 'loop { shoot }' },
    }),
  });
  const others: [string, (route: Route) => Promise<void>][] = [
    ['**/api/matches?*', (route) => route.fulfill({ json: { matches: [], more: false } })],
    ['**/api/versions/*', (route) => route.fulfill({ json: versionThat('ranked') })],
  ];
  for (const [address, answer] of others) await page.route(address, answer);
  for (const [address, waiting, there] of [
    ['/', /./, /./],
    ['/replays', /Your account comes by itself in a moment/, /no finished matches yet/],
    ['/workshop/submit?script=a', /Your account comes in a moment/, /Submit to ranked play/],
    [`/ranked/${VERSION}`, /The ranking comes in a moment/, /Version \d/],
  ] as const) {
    const state = await limitMe(page, 2);
    await open(page, address);
    await expect(header(page)).toContainText('Your account comes in a moment');
    await expect(main(page)).toContainText(waiting);
    await expect(page.getByRole('link', { name: /Sign in/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
    const { asked } = state;
    // Coming back to the tab doesn't ask before the time.
    await showAgain(page);
    expect(state.asked).toBe(asked);
    state.isLimited = false;
    await expect(header(page).getByRole('button', { name: me.name ?? '' })).toBeVisible();
    await expect(main(page)).toContainText(there);
    await page.unroute('**/api/me');
  }
  expect(await page.evaluate((key) => localStorage.getItem(key), `${KEY}a`)).not.toBeNull();
});

test('a match plays while the account has to wait, and what is private comes later', async ({
  page,
}) => {
  await countRequests(page, versionThat('ranked'));
  const state = await limitMe(page, 3);
  await open(page, `/replays/ranked/${idOf(200)}`);
  await expect(page.getByRole('slider', { name: 'Turn' })).toBeVisible();
  await expect(main(page).getByRole('alert')).toContainText('Your account comes by itself');
  state.isLimited = false;
  await expect(page.getByRole('region', { name: 'Your script this turn' })).toBeVisible();
  await expect(main(page).getByRole('alert')).toHaveCount(0);
});

test('a name and a sign-out that have to wait say so, and the player stays signed in', async ({
  page,
}) => {
  const state = await limitMe(page, 2);
  state.isLimited = false;
  await page.route(/\/api\/(me\/name|auth\/sign-out)$/, (route) => route.fulfill(limited(30)));
  await open(page, '/');
  const name = header(page).getByRole('button', { name: me.name ?? '' });
  await name.click();
  await page.getByRole('button', { name: 'Change display name' }).click();
  await page.getByRole('textbox', { name: 'Display name' }).fill('kilovolt');
  await page.getByRole('button', { name: 'Save name' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('alert')).toContainText('Wait about a minute, then try again.');
  await page.keyboard.press('Escape');
  await name.click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('alert')).toContainText('you’re still signed in');
  await expect(page.getByRole('alert')).toContainText('try again in a minute');
  await expect(name).toBeVisible();
});
