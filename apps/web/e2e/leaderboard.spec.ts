// The leaderboard. Most tests answer for the server, whose own answers are tested in `apps/api`.
import { expect, test, type Locator, type Page, type Route } from '@playwright/test';
import { apiExamples } from '../../../packages/contracts/fixtures/index.ts';
import type {
  LeaderboardEntry,
  MatchList,
  Me,
  Version,
} from '../../../packages/contracts/src/index.ts';
import { RECORD_HEADER } from '../../../packages/contracts/src/index.ts';
import { chooseName, header, newName, pretendSession, signIn } from './accounts.ts';
import { hasDatabase } from './database.ts';
import { addEntrant, addSeries, builtIn } from './ladder.ts';
import { boxOf, colorsAt, KEY, layoutProblems, open, store, textSmallerThan } from './page.ts';

const heading = (page: Page) => page.getByRole('heading', { level: 1 });
const rows = (page: Page) => page.getByRole('row').filter({ has: page.getByRole('cell') });
const previous = (page: Page) => page.getByRole('link', { name: 'Previous' });
const next = (page: Page) => page.getByRole('link', { name: 'Next' });
const places = (page: Page) => page.getByRole('main').locator('p[role=status]');
const find = (page: Page) => page.getByRole('button', { name: 'Find your place' });
const improve = (page: Page) => page.getByRole('link', { name: 'Improve your bot' });

const idOf = (number: number) => `00000000-0000-4000-8000-${number.toString(16).padStart(12, '0')}`;
const example = apiExamples.getMe.success.find(({ activeVersion }) => activeVersion);
if (!example?.activeVersion) throw new Error('The example has changed');
const active = example.activeVersion;

/** Who is at a rank, unless a test says otherwise. */
const entryAt = (rank: number): LeaderboardEntry => ({
  rank,
  player: { id: idOf(rank), name: `player_${rank}`, builtIn: false },
  rating: 1500 - rank,
  seriesPlayed: 5,
  winRate: 50,
  record: { win: 25, draw: 10, loss: 15 },
  latestMatchId: idOf(rank + 0x1000),
});

interface Ladder {
  total: number;
  /** Changes to some places. */
  at: Record<number, Partial<LeaderboardEntry>>;
  /** Answers in place of the ladder. */
  answer: ((route: Route, page: number) => Promise<unknown>) | null;
  /** Whether the server is from before there were wins, draws and losses. */
  isOld: boolean;
  /** What was asked for, as `page` or `page/pageSize`. */
  asked: string[];
}

/** Answers for the server from a ladder that a test can change at any time. */
async function serve(page: Page, about: Partial<Ladder> = {}): Promise<Ladder> {
  const ladder: Ladder = { total: 43, at: {}, answer: null, isOld: false, asked: [], ...about };
  await page.route('**/api/leaderboard?*', async (route) => {
    const query = new URL(route.request().url()).searchParams;
    const [number, pageSize] = [Number(query.get('page')), Number(query.get('pageSize') ?? 10)];
    // As the server does. A page that doesn't ask for the record gets none.
    expect(route.request().headers()[RECORD_HEADER.name]).toBe(RECORD_HEADER.value);
    ladder.asked.push(pageSize === 10 ? String(number) : `${number}/${pageSize}`);
    if (ladder.answer) await ladder.answer(route, number);
    else await fulfill(route, ladder, number, pageSize);
  });
  return ladder;
}
function fulfill(route: Route, { total, at, isOld }: Ladder, page: number, pageSize = 10) {
  const before = (page - 1) * pageSize;
  const length = Math.max(0, Math.min(pageSize, total - before));
  const entries = Array.from({ length }, (_, index) => {
    const rank = before + index + 1;
    const { record, ...entry } = { ...entryAt(rank), ...at[rank] };
    return isOld ? entry : { ...entry, record };
  });
  return route.fulfill({ json: { page, pageSize, total, entries } });
}

/** A player without a finished series. */
const unplayed: Partial<LeaderboardEntry> = {
  ...{ seriesPlayed: 0, winRate: null, latestMatchId: null },
  record: { win: 0, draw: 0, loss: 0 },
};

/** The cells of a row, as someone sees or hears them. */
const textsOf = async (row: Locator) =>
  (await row.locator('th, td').allInnerTexts()).map((cell) => cell.replace(/\s+/g, ' ').trim());

/** Signs a made-up player in. */
async function be(page: Page, me: Me, rank = 37) {
  await page.route('**/api/me', (route) => route.fulfill({ json: me }));
  await page.route('**/api/versions/*', (route) => {
    const version = apiExamples.getVersion.success.find(
      ({ ranking }) => ranking.status === 'ranked',
    );
    return route.fulfill({
      json: { ...version, ranking: { ...version?.ranking, rank } } as Version,
    });
  });
  await pretendSession(page);
}
const mine = (rank: number): Partial<LeaderboardEntry> => ({
  rank,
  player: { id: example.id, name: 'nightshift', builtIn: false },
});

test('everyone sees the ladder as the server has it, with built-in bots marked in words', async ({
  page,
}) => {
  const ladder = await serve(page, {
    at: {
      2: { player: { id: idOf(2), name: 'Sentry', builtIn: true }, rating: 1498 },
      // The server decides who is first among equals, and rounds.
      3: { rating: 1498 },
      4: { ...unplayed, rating: -12 },
      5: { winRate: 0, record: { win: 0, draw: 1, loss: 49 } },
    },
  });
  await open(page, '/leaderboard');
  await expect(heading(page)).toHaveText('Leaderboard');
  await expect(page).toHaveTitle('Leaderboard · Bot Arena');
  await expect(rows(page)).toHaveCount(10);
  const text = (index: number) => textsOf(rows(page).nth(index));
  expect(await text(0)).toEqual([
    '1',
    'player_1',
    '1499',
    '5',
    ...['25', '10', '15'],
    '50%',
    'Watch latest match of player_1',
  ]);
  expect((await text(1)).slice(0, 3)).toEqual(['2', 'Sentry built-in bot', '1498']);
  expect((await text(2)).slice(0, 3)).toEqual(['3', 'player_3', '1498']);
  expect(await text(3)).toEqual([
    ...['4', 'player_4', '−12', '0'],
    ...['0', '0', '0', 'None yet', 'No matches yet'],
  ]);
  expect((await text(4)).slice(4, 8)).toEqual(['0', '1', '49', '0%']);
  await expect(rows(page).nth(3).getByRole('link')).toHaveCount(0);
  await expect(
    page.getByRole('link', { name: 'Watch latest match of player_1' }).first(),
  ).toHaveAttribute('href', `/replays/ranked/${idOf(0x1001)}`);
  await expect(places(page)).toHaveText('Places 1 to 10');
  await expect(page.getByText('(you)')).toHaveCount(0);
  await expect(find(page)).toHaveCount(0);
  expect(ladder.asked).toEqual(['1']);
});

test('wins, draws and losses have the words, order and colors of ranked results', async ({
  page,
}) => {
  // The bot of #138: 16% looks poor, but it lost only 5.
  const record = { win: 8, draw: 37, loss: 5 };
  await serve(page, { at: { 1: { winRate: 16, record } } });
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await open(page, '/leaderboard');
    const cells = rows(page).first().getByRole('cell');
    // What a screen reader says with each cell. On a phone nobody sees the headers, but it does.
    const names = await page.getByRole('columnheader').allTextContents();
    expect(names).toEqual([
      ...['Rank', 'Player', 'Rating', 'Series played'],
      ...['Wins', 'Draws', 'Losses', 'Win rate', 'Replay'],
    ]);
    const colors = [];
    for (const [name, value] of [
      ['Wins', '8'],
      ['Draws', '37'],
      ['Losses', '5'],
    ] as const) {
      // The player is a header, so there is one cell less.
      const cell = cells.nth(names.indexOf(name) - 1);
      await expect(cell).toHaveText(value);
      if (width === 390) {
        const label = await cell.evaluate((node) => getComputedStyle(node, '::before').content);
        expect(label).toBe(`"${name}"`);
      }
      colors.push(await cell.locator('span').evaluate((node) => getComputedStyle(node).color));
    }
    const tokens = await page.evaluate(() =>
      ['you', 'text-muted', 'opponent-top'].map((name) => {
        const probe = document.body.appendChild(document.createElement('i'));
        probe.style.color = `var(--color-${name})`;
        const { color } = getComputedStyle(probe);
        probe.remove();
        return color;
      }),
    );
    expect(colors).toEqual(tokens);
    // Which matches these are, since a version's own results have fewer.
    await expect(
      page.getByText(
        'A series is 10 matches. All of a player’s versions count, and so do matches that others’ bots played against theirs.',
      ),
    ).toBeVisible();
  }
});

test('a server from before there were wins, draws and losses still has a leaderboard', async ({
  page,
}) => {
  // As after a rollback, or while a release is on its way.
  const ladder = await serve(page, { isOld: true, at: { 14: mine(14) } });
  await be(page, example, 14);
  await open(page, '/leaderboard');
  expect(await page.getByRole('columnheader').allTextContents()).toEqual([
    ...['Rank', 'Player', 'Rating', 'Series played', 'Win rate', 'Replay'],
  ]);
  expect(await textsOf(rows(page).first())).toEqual([
    ...['1', 'player_1', '1499', '5', '50%', 'Watch latest match of player_1'],
  ]);
  for (const width of [1280, 820, 390]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await layoutProblems(page), String(width)).toEqual([]);
  }
  await find(page).click();
  await expect(rows(page).filter({ hasText: 'nightshift (you)' })).toBeFocused();
  // The next page can come from the new one, and the one after that from the old one again.
  ladder.isOld = false;
  await next(page).click();
  await expect(places(page)).toHaveText('Places 21 to 30');
  await expect(page.getByRole('columnheader', { name: 'Draws' })).toBeAttached();
  ladder.isOld = true;
  await next(page).click();
  await expect(places(page)).toHaveText('Places 31 to 40');
  await expect(page.getByRole('columnheader', { name: 'Draws' })).toHaveCount(0);
});

test('each page has an address, and both ends say that they are the end', async ({ page }) => {
  const ladder = await serve(page);
  await open(page, '/leaderboard');
  await expect(previous(page)).toHaveAttribute('aria-disabled', 'true');
  await previous(page).click({ force: true });
  await expect(page).toHaveURL('/leaderboard');
  await next(page).click();
  await expect(page).toHaveURL('/leaderboard?page=2');
  await expect(places(page)).toHaveText('Places 11 to 20');
  // For someone who goes on with the keyboard.
  await expect(next(page)).toBeFocused();
  for (const last of ['30', '40']) {
    await page.keyboard.press('Enter');
    await expect(places(page)).toContainText(`to ${last}`);
  }
  await page.keyboard.press('Enter');
  await expect(places(page)).toHaveText('Places 41 to 43');
  await expect(rows(page)).toHaveCount(3);
  await expect(next(page)).toHaveAttribute('aria-disabled', 'true');
  await expect(next(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/leaderboard?page=5');
  expect(ladder.asked).toEqual(['1', '2', '3', '4', '5']);

  await page.goBack();
  await expect(places(page)).toHaveText('Places 31 to 40');
  await page.reload();
  await expect(places(page)).toHaveText('Places 31 to 40');
  await page.goForward();
  await expect(places(page)).toHaveText('Places 41 to 43');
  await previous(page).click();
  await expect(page).toHaveURL('/leaderboard?page=4');

  ladder.total = 4;
  await open(page, '/leaderboard');
  await expect(places(page)).toHaveText('Places 1 to 4');
  await expect(previous(page)).toHaveAttribute('aria-disabled', 'true');
  await expect(next(page)).toHaveAttribute('aria-disabled', 'true');
});

test('a page past the end, and one that can’t be, lead back', async ({ page }) => {
  const ladder = await serve(page);
  await open(page, '/leaderboard?page=9');
  await expect(page.getByText('Nobody is this far down. There are 43 places')).toBeVisible();
  await expect(next(page)).toHaveAttribute('aria-disabled', 'true');
  await previous(page).click();
  await expect(page).toHaveURL('/leaderboard?page=5');
  await expect(rows(page)).toHaveCount(3);
  // Players are only ever added, but a link can be from another site.
  await page.goBack();
  await page.getByRole('link', { name: 'See the last page' }).click();
  await expect(page).toHaveURL('/leaderboard?page=5');

  const { length } = ladder.asked;
  await open(page, '/leaderboard?page=0');
  await expect(
    page.getByText('This address doesn’t lead to a page of the leaderboard.'),
  ).toBeVisible();
  expect(ladder.asked).toHaveLength(length);
  await page.getByRole('link', { name: 'See the first page' }).click();
  await expect(places(page)).toHaveText('Places 1 to 10');
});

test('someone who pages quickly asks little of the server, and ends up where they wanted', async ({
  page,
}) => {
  const ladder = await serve(page, { total: 400 });
  await open(page, '/leaderboard');
  let open_ = 0;
  let most = 0;
  let release = Promise.withResolvers<undefined>();
  ladder.answer = async (route, number) => {
    open_ += 1;
    most = Math.max(most, open_);
    await release.promise;
    open_ -= 1;
    await fulfill(route, ladder, number);
  };
  for (let click = 0; click < 12; click += 1) await next(page).click();
  await expect(page).toHaveURL('/leaderboard?page=13');
  // What was there can still be read, and says that it isn't this page.
  await expect(rows(page).first()).toContainText('player_1');
  await expect(page.getByRole('table')).toHaveAttribute('aria-busy', 'true');
  await expect(places(page)).toHaveText('The leaderboard is loading…');
  expect(ladder.asked).toEqual(['1', '2']);
  const seen: string[] = [];
  await page.exposeFunction('note', (text: string) => seen.push(text));
  await page.evaluate(() => {
    const { note } = window as unknown as { note: (text: string) => void };
    new MutationObserver(() => {
      note(document.querySelector('tbody')?.textContent ?? '');
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  release.resolve(undefined);
  await expect(places(page)).toHaveText('Places 121 to 130');
  expect(ladder.asked).toEqual(['1', '2', '13']);
  expect(most).toBe(1);
  expect(seen.filter((text) => text.includes('player_11'))).toEqual([]);

  // A page that is left asks for nothing more, and its answer does nothing.
  release = Promise.withResolvers();
  await next(page).click();
  await expect.poll(() => ladder.asked.length).toBe(4);
  await next(page).click();
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Workshop' })
    .click();
  release.resolve(undefined);
  await expect(heading(page)).toHaveText('Workshop');
  await page.waitForLoadState('networkidle');
  expect(ladder.asked).toHaveLength(4);
});

test('the signed-in player sees which row is theirs, and finds it from any page', async ({
  page,
}) => {
  const ladder = await serve(page, { total: 400, at: { 112: mine(112) } });
  // Others have passed them since they were ranked.
  await be(page, example, 37);
  await open(page, '/leaderboard');
  await expect(rows(page)).toHaveCount(10);
  await expect(page.getByText('(you)')).toHaveCount(0);
  await find(page).click();
  await expect(page).toHaveURL('/leaderboard?page=12');
  const row = rows(page).filter({ hasText: 'nightshift (you)' });
  await expect(row).toBeFocused();
  await expect(row).toBeInViewport();
  await expect(find(page)).toHaveCount(0);
  expect(ladder.asked).toEqual(['1', '1/50', '2/50', '3/50', '12']);
  // One color more than the row above it.
  const [own, other] = [await boxOf(row), await boxOf(rows(page).first())];
  const [a, b] = await colorsAt(page, [
    [own.x + 4, own.y + 10],
    [other.x + 4, other.y + 10],
  ]);
  expect(a).not.toBe(b);
  await page.reload();
  await expect(row).toBeVisible();

  // Someone else's place, once they're the one who is signed in.
  const second = { ...example, id: idOf(115), name: 'player_115' };
  await page.route('**/api/me', (route) => route.fulfill({ json: second }));
  await pretendSession(page, 'y');
  await expect(rows(page).filter({ hasText: '(you)' })).toHaveText(/player_115 \(you\)/);
  await expect(page.getByText('(you)')).toHaveCount(1);
});

test('looking for one’s place says so if it can’t be found, and stops with the page', async ({
  page,
}) => {
  const ladder = await serve(page, { total: 5000 });
  await be(page, example);
  await open(page, '/leaderboard');
  await find(page).click();
  const message = page.getByRole('main').getByRole('alert').filter({ hasText: /./ });
  await expect(message).toContainText('Your place couldn’t be found.');
  // Ten requests at the most.
  expect(ladder.asked).toHaveLength(11);
  ladder.answer = (route) =>
    route.fulfill({
      status: 429,
      headers: { 'retry-after': '9' },
      json: { error: 'rate-limited' },
    });
  await find(page).click();
  await expect(message).toContainText('Wait 9 seconds, then try again.');
  await expect(rows(page)).toHaveCount(10);
  ladder.answer = null;
  // As if the wait were over: the next test is about it.
  await page.reload();
  await expect(rows(page)).toHaveCount(10);
  const held = Promise.withResolvers<undefined>();
  await page.route('**/api/versions/*', async (route) => {
    await held.promise;
    await route.fallback();
  });
  const { length } = ladder.asked;
  await find(page).click();
  await expect(page.getByRole('button', { name: 'Looking for your place…' })).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Workshop' })
    .click();
  held.resolve(undefined);
  await page.waitForLoadState('networkidle');
  await expect(page).toHaveURL('/workshop');
  expect(ladder.asked).toHaveLength(length);
});

test('a player whose place is on the page that is open by now gets to it there', async ({
  page,
}) => {
  const ladder = await serve(page);
  await be(page, example, 4);
  await open(page, '/leaderboard?page=2');
  await expect(rows(page)).toHaveCount(10);
  const row = rows(page).filter({ hasText: 'nightshift (you)' });
  // Ranked from another tab, after this list was loaded.
  ladder.at[14] = mine(14);
  const steps = await page.evaluate(() => history.length);
  await find(page).click();
  await expect(row).toBeFocused();
  await expect(page).toHaveURL('/leaderboard?page=2');
  await expect(find(page)).toHaveCount(0);
  expect(ladder.asked).toEqual(['2', '1/50', '2']);
  expect(await page.evaluate(() => history.length)).toBe(steps);
  // Nothing is left of the search.
  await next(page).focus();
  await page.keyboard.press('Enter');
  await expect(places(page)).toHaveText('Places 21 to 30');
  await expect(next(page)).toBeFocused();
});

test('a player who moves or goes while they are looked for is told so', async ({ page }) => {
  const ladder = await serve(page, { at: { 14: mine(14) } });
  await be(page, example, 14);
  // Found on the second page, and gone from it before it comes.
  ladder.answer = async (route, number) => {
    const size = new URL(route.request().url()).searchParams.get('pageSize');
    if (size === null && number === 2) ladder.at = {};
    await fulfill(route, ladder, number, Number(size ?? 10));
  };
  await open(page, '/leaderboard');
  await expect(rows(page)).toHaveCount(10);
  await find(page).click();
  const message = page.getByRole('main').getByRole('alert').filter({ hasText: /./ });
  await expect(message).toHaveText(/^Your place changed just now/);
  await expect(page).toHaveURL('/leaderboard?page=2');
  await expect(find(page)).toBeFocused();
  // Nowhere on the whole ladder.
  await page.keyboard.press('Enter');
  await expect(message).toHaveText(/^You weren’t found on the leaderboard/);
  await expect(find(page)).toBeFocused();
  ladder.answer = null;
  ladder.at = { 14: mine(14) };
  await page.keyboard.press('Enter');
  await expect(rows(page).filter({ hasText: 'nightshift (you)' })).toBeFocused();
  await expect(message).toHaveCount(0);

  // The page itself doesn't come, and nothing takes the focus later.
  ladder.at = {};
  await open(page, '/leaderboard');
  await expect(rows(page)).toHaveCount(10);
  ladder.at = { 14: mine(14) };
  ladder.answer = async (route, number) => {
    const size = new URL(route.request().url()).searchParams.get('pageSize');
    if (size === null) await route.abort();
    else await fulfill(route, ladder, number, Number(size));
  };
  await find(page).click();
  await expect(message).toContainText('The server can’t be reached.');
  ladder.answer = null;
  await next(page).focus();
  await page.keyboard.press('Enter');
  await expect(places(page)).toHaveText('Places 21 to 30');
  await expect(next(page)).toBeFocused();
});

test('looking for one’s place waits as long as the server asks, and says so', async ({ page }) => {
  await page.clock.install();
  const ladder = await serve(page, { at: { 14: mine(14) } });
  await be(page, example, 14);
  await open(page, '/leaderboard');
  await expect(rows(page)).toHaveCount(10);
  await page.clock.pauseAt(Date.now() + 60_000);
  ladder.answer = (route) =>
    route.fulfill({
      status: 429,
      headers: { 'retry-after': '20' },
      json: { error: 'rate-limited' },
    });
  await find(page).click();
  const message = page.getByRole('main').getByRole('alert').filter({ hasText: /./ });
  await expect(message).toContainText('Wait 20 seconds, then try again.');
  ladder.answer = null;
  await page.clock.runFor(5_000);
  // Also from another page of the list.
  await next(page).click();
  ladder.at = { 34: mine(34) };
  await next(page).click();
  await expect(places(page)).toHaveText('Places 21 to 30');
  const { length } = ladder.asked;
  await find(page).click();
  await expect(message).toContainText('Your place is looked up in 15 seconds.');
  const busy = page.getByRole('button', { name: 'Looking for your place…' });
  await busy.click({ force: true });
  await page.clock.runFor(14_000);
  await expect(busy).toBeVisible();
  expect(ladder.asked).toHaveLength(length);
  await page.clock.runFor(1_500);
  await expect(rows(page).filter({ hasText: 'nightshift (you)' })).toBeFocused();
  expect(ladder.asked.slice(length)).toEqual(['1/50', '4']);
});

test('a link to the page that is open loads it again', async ({ page }) => {
  const ladder = await serve(page);
  await open(page, '/leaderboard');
  await expect(rows(page).first()).toContainText('player_1');
  ladder.at = { 1: { player: { id: idOf(500), name: 'newcomer', builtIn: false } } };
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Leaderboard' })
    .click();
  await expect(rows(page).first()).toContainText('newcomer');
  expect(ladder.asked).toEqual(['1', '1']);
});

test('the 3D arena isn’t downloaded for the leaderboard', async ({ page }) => {
  const files: string[] = [];
  page.on('request', (request) => files.push(request.url()));
  await serve(page);
  await open(page, '/leaderboard');
  await expect(rows(page)).toHaveCount(10);
  await page.waitForLoadState('networkidle');
  expect(files.filter((url) => /\/LeaderboardPage-[^/]*\.js$/.test(url))).toHaveLength(1);
  expect(files.filter((url) => /\/ArenaViewer-[^/]*\.js$/.test(url))).toEqual([]);
});

test('“Improve your bot” leads to the bot, or to where there is one', async ({ page }) => {
  await serve(page);
  const script = (name: string) =>
    JSON.stringify({ format: 1, name, content: { type: 'text', text: 'shoot' } });
  await open(page, '/leaderboard');
  await expect(page.getByRole('link', { name: 'Choose a bot' })).toHaveAttribute('href', '/');
  await store(page, { a: script(active.botName), b: script('Other') });
  await open(page, '/leaderboard');
  await expect(improve(page)).toHaveAttribute('href', '/workshop');
  await be(page, example);
  await expect(improve(page)).toHaveAttribute('href', '/workshop?script=a');
  await improve(page).click();
  await expect(page.locator('.cm-content')).toHaveText('shoot');
  await page.evaluate((prefix) => {
    localStorage.removeItem(`${prefix}a`);
    localStorage.removeItem(`${prefix}b`);
  }, KEY);
  await open(page, '/leaderboard');
  await expect(improve(page)).toHaveAttribute('href', `/ranked/${active.id}`);
});

test('every failure says what is wrong, and goes on when it can', async ({ page }) => {
  const ladder = await serve(page);
  const alert = page.getByRole('main').getByRole('alert');
  const again = page.getByRole('main').getByRole('button', { name: 'Try again' });
  const answers: [string, (route: Route) => Promise<unknown>][] = [
    ['The server can’t be reached.', (route) => route.abort()],
    [
      'Something went wrong on the server, so the leaderboard can’t be shown.',
      (route) => route.fulfill({ status: 500, json: { error: 'internal' } }),
    ],
    ['The server can’t be reached.', (route) => route.fulfill({ status: 502, body: '<html>' })],
    ['The server can’t be reached.', (route) => route.fulfill({ json: { entries: [] } })],
  ];
  for (const [words, answer] of answers) {
    ladder.answer = answer;
    await open(page, '/leaderboard?page=2');
    await expect(alert).toContainText(words);
    await expect(heading(page)).toHaveText('Leaderboard');
    const { length } = ladder.asked;
    await again.click();
    await expect.poll(() => ladder.asked.length).toBe(length + 1);
    // The answer is the same as before, so the page says that it asked.
    await expect(alert.locator('xpath=..')).toContainText('Tried again 1 time, without success.');
    await expect(alert).toContainText(words);
    ladder.answer = null;
    await again.click();
    await expect(places(page)).toHaveText('Places 11 to 20');
    await expect(alert).toHaveCount(0);
    // The button that was used is gone.
    await expect(page.getByRole('main')).toBeFocused();
  }
  // The page before is still a way out of one that fails.
  ladder.answer = (route, number) =>
    number === 3 ? route.abort() : fulfill(route, ladder, number);
  await next(page).click();
  await expect(alert).toBeVisible();
  await expect(rows(page)).toHaveCount(0);
  await previous(page).click();
  await expect(places(page)).toHaveText('Places 11 to 20');
});

test('too many requests: the page waits as long as it’s asked to, and then goes on by itself', async ({
  page,
}) => {
  await page.clock.install();
  const ladder = await serve(page);
  await open(page, '/leaderboard');
  await page.clock.pauseAt(Date.now() + 60_000);
  ladder.answer = (route) =>
    route.fulfill({
      status: 429,
      headers: { 'retry-after': '20' },
      json: { error: 'rate-limited' },
    });
  await next(page).click();
  const alert = page.getByRole('main').getByRole('alert');
  await expect(alert).toContainText('The leaderboard comes by itself in 20 seconds.');
  await expect(page.getByRole('main').getByRole('button')).toHaveCount(0);
  ladder.answer = null;
  // Going to another page doesn't shorten it.
  await previous(page).click();
  await expect(page).toHaveURL('/leaderboard');
  await page.clock.runFor(19_000);
  expect(ladder.asked).toEqual(['1', '2']);
  await page.clock.runFor(1_500);
  await expect(places(page)).toHaveText('Places 1 to 10');
  await expect(alert).toHaveCount(0);
});

test('a site without a database says that there is no ranked play', async ({ page }) => {
  await serve(page, { total: 0 });
  await open(page, '/leaderboard');
  await expect(page.getByText('ranked play isn’t available on this site')).toBeVisible();
  await expect(next(page)).toHaveCount(0);
});

test('it is where the design has it', async ({ page }) => {
  const longName = { id: idOf(12), name: 'W'.repeat(20), builtIn: false };
  const ladder = await serve(page, { at: { 9: mine(9) } });
  await be(page, example);
  await page.setViewportSize({ width: 1440, height: 970 });
  await open(page, '/leaderboard');
  await expect(rows(page)).toHaveCount(10);
  // From 07-leaderboard.png, which is drawn at 1650 of 1440 pixels.
  const at = (value: number) => (value * 1440) / 1650;
  const main = await boxOf(improve(page));
  expect(Math.abs(main.right - at(1431))).toBeLessThan(6);
  const table = await boxOf(page.getByRole('table'));
  expect(Math.abs(table.x - at(220))).toBeLessThan(6);
  expect(Math.abs(table.right - at(1431))).toBeLessThan(6);
  for (const [name, right] of [
    ['Rank', 311],
    ['Replay', 1413],
  ] as const) {
    const cell = await boxOf(page.getByRole('columnheader', { name }));
    expect(Math.abs(cell.right - 16 - at(right)), name).toBeLessThan(6);
  }
  // The design has no wins, draws and losses, so the numbers begin further to the left. They're the
  // same from page to page, whatever the numbers are.
  const headers = page.getByRole('columnheader');
  const rights = async () => {
    const boxes = await Promise.all((await headers.all()).map((header) => boxOf(header)));
    return boxes.map(({ right }) => Math.round(right));
  };
  const before = await rights();
  ladder.at = { 9: mine(9), 11: { ...unplayed, rating: -12 }, 12: { player: longName } };
  await next(page).click();
  await expect(places(page)).toHaveText('Places 11 to 20');
  for (const [index, right] of (await rights()).entries()) {
    // Fonts are a little wider on some systems.
    expect(Math.abs(right - (before[index] ?? NaN)), `column ${index}`).toBeLessThan(4);
  }
  await previous(page).click();
  await expect(places(page)).toHaveText('Places 1 to 10');
  const player = await boxOf(page.getByRole('columnheader', { name: 'Player' }));
  expect(Math.abs(player.x + 16 - at(347))).toBeLessThan(6);
  for (const [index, y] of [
    [0, 337],
    [8, 859],
  ] as const) {
    const row = await boxOf(rows(page).nth(index));
    expect(Math.abs(row.y + row.height / 2 - at(y)), `row ${index}`).toBeLessThan(12);
  }
});

test('it fits at every width, and a finger can hit every link', async ({ page }) => {
  const long = (rank: number, builtIn = false): Partial<LeaderboardEntry> => ({
    player: { id: idOf(rank), name: 'W'.repeat(20), builtIn },
  });
  // More than anyone has played, and as wide as numbers get.
  const many: Partial<LeaderboardEntry> = {
    ...{ rating: -1888, seriesPlayed: 28_888, winRate: 31 },
    record: { win: 88_888, draw: 88_888, loss: 111_104 },
  };
  const ladder = await serve(page, {
    at: { 1: { ...long(1), ...many }, 2: { ...long(2, true), ...many }, 4: unplayed },
  });
  ladder.at[3] = {
    ...long(3),
    ...many,
    player: { id: example.id, name: 'W'.repeat(20), builtIn: false },
  };
  await be(page, example);
  for (const address of ['/leaderboard', '/leaderboard?page=5', '/leaderboard?page=9']) {
    await open(page, address);
    for (const width of [1650, 1280, 1199, 1000, 820, 800, 799, 390]) {
      await page.setViewportSize({ width, height: 720 });
      expect(await layoutProblems(page), `${address} at ${width}`).toEqual([]);
    }
    expect(await textSmallerThan(page, 15)).toEqual([]);
    for (const link of await page.getByRole('main').getByRole('link').all()) {
      expect((await boxOf(link)).height).toBeGreaterThanOrEqual(40);
    }
  }
});

test('Back leads to the same place in a list that is longer than the window', async ({ page }) => {
  await serve(page);
  await page.route('**/api/matches/*', (route) =>
    route.fulfill({ status: 404, json: { error: 'not-found' } }),
  );
  await page.setViewportSize({ width: 390, height: 700 });
  await open(page, '/leaderboard');
  const link = page.getByRole('link', { name: /player_8$/ });
  await link.scrollIntoViewIfNeeded();
  const { y } = await boxOf(link);
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(300);
  await link.click();
  await expect(heading(page)).toHaveText('Replay not found');
  await page.goBack();
  await expect.poll(async () => Math.round((await boxOf(link)).y)).toBe(Math.round(y));
  // The next page starts at its top.
  await next(page).click();
  await expect(rows(page).first()).toContainText('player_11');
  await expect(rows(page).first()).toBeInViewport();
});

const listOf = async (page: Page, player: string) =>
  (await (await page.request.get(`/api/matches?player=${player}`)).json()) as MatchList;

test('with a real server, a player finds themselves and watches a match of another', async ({
  page,
}) => {
  test.skip(!hasDatabase, 'DATABASE_URL is not set');
  const [me, other] = [await addEntrant({ rating: 700 }), await addEntrant({ rating: 710 })];
  await addSeries(me, await builtIn('sentry'));
  await addSeries(other, me);
  await page.goto('/leaderboard');
  await signIn(page, me.account);
  const row = rows(page).filter({ hasText: `${me.name} (you)` });
  const latest = row.getByRole('link', { name: `Watch latest match of ${me.name}` });
  // Players of other tests come and move all the time, and can play against this one.
  await expect(async () => {
    await page.goto('/leaderboard');
    // One or the other: it can be on the first page, if the run has few players.
    await expect(row.or(find(page))).toBeVisible();
    if (await find(page).isVisible()) await find(page).click();
    await expect(row).toBeVisible({ timeout: 3_000 });
    const { matches, more } = await listOf(page, me.id);
    expect(await latest.getAttribute('href')).toBe(`/replays/ranked/${matches[0]?.id}`);
    // Every match of the list is in one of the three, from this player's side.
    expect(more).toBe(false);
    const count = (outcome: string) =>
      String(matches.filter((one) => one.outcome === outcome).length);
    expect((await textsOf(row)).slice(3, 7)).toEqual([
      ...[String(matches.length / 10), count('win'), count('draw'), count('loss')],
    ]);
  }).toPass();
  const href = (await latest.getAttribute('href')) ?? '';
  await latest.click();
  await expect(page).toHaveURL(href);
  await expect(page).toHaveTitle(new RegExp(`\\b${me.name}\\b`));
  await expect(page.getByRole('region', { name: 'Your script this turn' })).toBeVisible();
});

test('a new player sees the leaderboard without a place on it', async ({ page }) => {
  test.skip(!hasDatabase, 'DATABASE_URL is not set');
  await page.goto('/leaderboard');
  await signIn(page);
  await chooseName(page, newName());
  await expect(header(page).getByRole('button', { name: 'Choose a name' })).toHaveCount(0);
  await expect(rows(page).first()).toBeVisible();
  await expect(find(page)).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Choose a bot' })).toBeVisible();
});
