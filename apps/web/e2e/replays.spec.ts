// Watching ranked matches, and the list of one's own. What a visitor, a stranger and a player of the
// match get to see is tested with a server that would give everything to everyone.
import { expect, test, type Page, type Route } from '@playwright/test';
import { apiExamples } from '../../../packages/contracts/fixtures/index.ts';
import type {
  BotId,
  Match,
  MatchSummary,
  MatchTrace,
  Me,
  Player,
  Program,
} from '../../../packages/contracts/src/index.ts';
import { arena1 } from '../../../packages/contracts/src/index.ts';
import { playMatch } from '../../../packages/engine/src/index.ts';
import { builtInPrograms, parseScript } from '../../../packages/script/src/index.ts';
import { changeAccount, header, pretendSession, showAgain, signIn } from './accounts.ts';
import { hasDatabase } from './database.ts';
import { addEntrant, addSeries, builtIn, submitAs } from './ladder.ts';
import { boxOf, KEY, layoutProblems, open, store, stored, textSmallerThan } from './page.ts';

const idOf = (number: number) => `00000000-0000-4000-8000-${number.toString(16).padStart(12, '0')}`;
const heading = (page: Page) => page.getByRole('heading', { level: 1 });
const main = (page: Page) => page.getByRole('main');
const timeline = (page: Page) => page.getByRole('slider', { name: 'Turn' });
const notice = (page: Page) => main(page).getByRole('alert');
const again = (page: Page) => main(page).getByRole('button', { name: 'Try again' });
const yours = (page: Page) => page.getByRole('region', { name: 'Your script this turn' });
const practiceStart = (page: Page) =>
  main(page).getByRole('button', { name: 'Practice this start' });
const sensors = (page: Page) => page.getByRole('checkbox', { name: 'Show sensors' });
const inGrid = (page: Page) => page.getByRole('button', { name: '2D grid' });
const effects = (page: Page) => page.locator('[data-part=scan], [data-part=radar]');

const programOf = (text: string): Program => {
  const { program } = parseScript(text);
  if (!program) throw new Error('The script has mistakes');
  return program;
};
/** What was submitted. Nothing else on any page has these words. */
const SECRET = 'Codename Zebra';
const submitted = programOf(
  'loop { if radar is ahead { shoot } else if scan is empty { move } else { turn left } }',
);
const SCRIPT_TEXT = 'if radar is ahead';

const me: Player = { id: idOf(1), name: 'nightshift', builtIn: false };
const other: Player = { id: idOf(2), name: 'kilovolt', builtIn: false };
const sentry: Player = { id: idOf(3), name: 'Sentry', builtIn: true };
const accountOf = ({ id, name }: Player): Me => ({ id, name, activeVersion: null });
const MATCH = idOf(100);
const ADDRESS = `/replays/ranked/${MATCH}`;

interface Server {
  match: Match;
  traces: Record<BotId, MatchTrace>;
  /** Who is signed in, for `/api/me`. */
  viewer: Player | null;
  /** The bots that a trace was asked for. */
  asked: BotId[];
  matchesAsked: number;
  onMatch: ((route: Route) => Promise<unknown>) | null;
  onTrace: ((route: Route, bot: BotId) => Promise<unknown>) | null;
}

/** A server that would show every script to anyone. */
async function serve(
  page: Page,
  players: Record<BotId, Player>,
  viewer: Player | null,
  seed = '000004',
) {
  const scripts = {
    A: players.A.builtIn ? builtInPrograms.sentry : submitted,
    B: players.B.builtIn ? builtInPrograms.sentry : submitted,
  };
  const { log, traces } = playMatch({ map: arena1, seed, scripts });
  const traceOf = (bot: BotId): MatchTrace =>
    players[bot].builtIn
      ? { builtIn: true, name: 'Sentry', script: scripts[bot], trace: traces[bot] }
      : {
          ...{ builtIn: false, versionId: idOf(50), versionNumber: 3, botName: SECRET },
          ...{ script: scripts[bot], trace: traces[bot] },
        };
  const server: Server = {
    match: { id: MATCH, playedAt: '2026-12-22T10:15:00.000Z', players, log },
    traces: { A: traceOf('A'), B: traceOf('B') },
    ...{ viewer, asked: [], matchesAsked: 0, onMatch: null, onTrace: null },
  };
  await page.route('**/api/me', (route) =>
    server.viewer
      ? route.fulfill({ json: accountOf(server.viewer) })
      : route.fulfill({ status: 401, json: { error: 'signed-out' } }),
  );
  await page.route(`**/api/matches/${MATCH}`, (route) => {
    server.matchesAsked += 1;
    return server.onMatch ? server.onMatch(route) : route.fulfill({ json: server.match });
  });
  await page.route(`**/api/matches/${MATCH}/trace?*`, (route) => {
    const bot = new URL(route.request().url()).searchParams.get('bot') as BotId;
    server.asked.push(bot);
    return server.onTrace
      ? server.onTrace(route, bot)
      : route.fulfill({ json: server.traces[bot] });
  });
  if (viewer) await pretendSession(page);
  return server;
}

/** Everything of a page that could hold something of a player. */
const allOf = async (page: Page) =>
  JSON.stringify([
    await page.content(),
    await page.title(),
    page.url(),
    await stored(page),
    await page.evaluate(() => [
      JSON.stringify(history.state),
      JSON.stringify(Object.entries(sessionStorage)),
    ]),
  ]);

/** As in a browser that doesn't tell a page about a cookie that another tab changed. */
const hearNothing = (page: Page) =>
  page.addInitScript(() => {
    Object.defineProperty(window, 'cookieStore', { value: undefined });
  });

/** Everything that is on the page from now on, even for a moment. */
async function watchTexts(page: Page): Promise<string[]> {
  const seen: string[] = [];
  await page.exposeFunction('note', (text: string) => seen.push(text));
  await page.evaluate(() => {
    const { note } = window as unknown as { note: (text: string) => void };
    new MutationObserver(() => {
      note(document.querySelector('main')?.textContent ?? '');
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  return seen;
}

/** Looks at every turn that could have an effect of a sensor. */
async function expectNoSecrets(page: Page) {
  await inGrid(page).click();
  const last = Number(await timeline(page).getAttribute('max'));
  for (const turn of [0, 1, 2, 3, Math.floor(last / 2), last]) {
    await timeline(page).fill(String(turn));
    await expect(effects(page)).toHaveCount(0);
  }
  await expect(sensors(page)).toHaveCount(0);
  await expect(page.getByRole('region', { name: /script this turn/ })).toHaveCount(0);
  await expect(main(page).getByRole('button', { name: /^Edit/ })).toHaveCount(0);
  const all = await allOf(page);
  expect(all).not.toContain(SECRET);
  expect(all).not.toContain(SCRIPT_TEXT);
}

for (const [who, viewer] of [
  ['a visitor', null],
  ['someone else who is signed in', { id: idOf(9), name: 'third', builtIn: false }],
] as const) {
  test(`${who} watches a match between others by their names, and nothing more`, async ({
    page,
  }) => {
    const server = await serve(page, { A: me, B: other }, viewer);
    await open(page, ADDRESS);
    await expect(timeline(page)).toBeVisible();
    await expect(page).toHaveTitle('nightshift against kilovolt · Bot Arena');
    await expect(heading(page)).toHaveText(/nightshift|kilovolt/);
    await expect(heading(page)).not.toHaveText(/\byou\b/i);
    await expect(page.getByText('Ranked match, seed 000004')).toBeVisible();
    await expectNoSecrets(page);
    await expect(page.getByRole('img', { name: 'health' }).locator('bdi')).toHaveText([
      'nightshift',
      'kilovolt',
    ]);
    // It isn't only hidden: it was never asked for.
    expect(server.asked).toEqual([]);
    expect(server.matchesAsked).toBe(1);

    // Every control that a practice replay has.
    await timeline(page).fill('0');
    await page.getByRole('button', { name: 'Step forward' }).click();
    await expect(page.getByText(/^Turn 1 of \d+$/)).toBeVisible();
    await page.keyboard.press('ArrowLeft');
    await expect(page.getByText(/^Start of \d+ turns$/)).toBeVisible();
    await page.getByRole('button', { name: '3D arena' }).click();
    await page.getByRole('button', { name: 'Follow nightshift' }).click();
    await page.keyboard.press('Space');
    await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
    await expect(page.getByText(/^Turn 2 of \d+$/)).toBeVisible();
  });
}

test('a ranked match shows its result and opens shortly before the first hit, for everyone', async ({
  page,
}) => {
  const beginning = page.getByRole('button', { name: 'Watch from the beginning' });
  for (const viewer of [null, me]) {
    // The first hit is on turn 5 from the first of these starts. From the other one, there is none.
    for (const [seed, counter] of [
      ['00013a', 'Turn 1 of 7'],
      ['000004', 'Start of 200 turns'],
    ] as const) {
      await page.unrouteAll();
      await serve(page, { A: me, B: sentry }, viewer, seed);
      for (const again of [false, true]) {
        if (again) await page.reload();
        else await open(page, ADDRESS);
        await expect(page.getByText(counter, { exact: true })).toBeVisible();
        await expect(heading(page)).toHaveText(/ (beat|drew|and Sentry drew).* on turn \d+/);
        await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Show result' })).toHaveCount(0);
      }
      if (seed === '000004') {
        await expect(beginning).toHaveCount(0);
        continue;
      }
      await timeline(page).fill('5');
      await beginning.click();
      await expect(page.getByText('Turn 1 of 7', { exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
    }
  }
});

test('against a built-in bot, everyone sees that one’s script, and only that one’s', async ({
  page,
}) => {
  const server = await serve(page, { A: me, B: sentry }, null);
  await open(page, ADDRESS);
  await expect(page.getByRole('region', { name: 'Sentry’s script this turn' })).toBeVisible();
  await expect(main(page).getByRole('button', { name: /Show (yours|night)/ })).toHaveCount(0);
  await expect(main(page).getByRole('button', { name: /^Edit/ })).toHaveCount(0);
  await inGrid(page).click();
  await timeline(page).fill('1');
  await expect(effects(page).first()).toBeVisible();
  expect(server.asked).toEqual(['B']);
  const all = await allOf(page);
  expect(all).not.toContain(SECRET);
  expect(all).not.toContain(SCRIPT_TEXT);
});

for (const side of ['A', 'B'] as const) {
  test(`a player sees their script as it was when submitted, as bot ${side}`, async ({ page }) => {
    // Today's version of it is another one.
    const today = { format: 1, name: SECRET, content: { type: 'text', text: 'loop { shoot }' } };
    await store(page, { today: JSON.stringify(today) });
    const players = side === 'A' ? { A: me, B: other } : { A: other, B: me };
    const server = await serve(page, players, me);
    await open(page, ADDRESS);
    await expect(yours(page).locator('pre')).toContainText(SCRIPT_TEXT);
    await expect(yours(page)).toContainText('This is version 3, as you submitted it.');
    await expect(yours(page).locator('pre')).not.toContainText('loop { shoot }');
    await expect(sensors(page)).toBeChecked();
    // Nothing of the opponent's.
    expect(server.asked).toEqual([side]);
    await expect(main(page).getByRole('button', { name: /^Show / })).toHaveCount(0);
    await expect(heading(page)).toHaveText(/\byou\b/i);
    await inGrid(page).click();
    await timeline(page).fill('1');
    await expect(effects(page).first()).toBeVisible();
    await sensors(page).click();
    await expect(effects(page)).toHaveCount(0);

    // It opens as a script of its own, at that line, and the one of today stays.
    const button = yours(page).getByRole('button', { name: /^Edit line \d+$/ });
    await button.click();
    await expect(page).toHaveURL(/\/workshop\?script=/);
    await expect(page.locator('pre')).toContainText(SCRIPT_TEXT);
    await expect(page.locator('.blocklyDraggable.blocklySelected')).toHaveCount(1);
    const scripts = Object.entries(await stored(page)).filter(([key]) => key.startsWith(KEY));
    expect(scripts).toHaveLength(2);
    expect(scripts.find(([key]) => key === `${KEY}today`)?.[1]).toBe(JSON.stringify(today));
    // Back leads to the same turn, and doing it again makes no third one.
    await page.goBack();
    await expect(page.getByText(/^Turn 1 of \d+$/)).toBeVisible();
    await button.click();
    await expect(page).toHaveURL(/\/workshop\?script=/);
    expect(Object.keys(await stored(page)).filter((key) => key.startsWith(KEY))).toHaveLength(2);
  });
}

test('an answer for one player that comes after another signed in never shows', async ({
  page,
}) => {
  const server = await serve(page, { A: me, B: other }, me);
  const held = Promise.withResolvers<undefined>();
  server.onTrace = async (route, bot) => {
    await held.promise;
    // The page may have given up on it already.
    await route.fulfill({ json: server.traces[bot] }).catch(() => undefined);
  };
  await hearNothing(page);
  await page.goto(ADDRESS);
  await expect.poll(() => server.asked).toEqual(['A']);
  const seen = await watchTexts(page);
  server.viewer = { id: idOf(9), name: 'third', builtIn: false };
  // The answer arrives before anything told this tab about the change.
  await pretendSession(page, 'y');
  held.resolve(undefined);
  await expect(timeline(page)).toBeVisible();
  await expect(header(page).getByRole('button', { name: 'third' })).toBeVisible();
  await expectNoSecrets(page);
  expect(seen.filter((text) => text.includes(SCRIPT_TEXT))).toEqual([]);
  expect(server.asked).toEqual(['A']);
});

test('nothing private stays when the account changes while a replay is playing', async ({
  page,
}) => {
  const server = await serve(page, { A: me, B: other }, me);
  await open(page, '/replays');
  await open(page, ADDRESS);
  await expect(yours(page)).toBeVisible();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByText(/^Turn 2 of \d+$/)).toBeVisible();
  server.viewer = other;
  // The other player of this match, who has a side of their own.
  await pretendSession(page, 'y');
  const held = Promise.withResolvers<undefined>();
  server.onTrace = async (route, bot) => {
    await held.promise;
    await route.fulfill({ json: server.traces[bot] });
  };
  await showAgain(page);
  await expect(header(page).getByRole('button', { name: 'kilovolt' })).toBeVisible();
  await expect(yours(page)).toHaveCount(0);
  expect(await allOf(page)).not.toContain(SCRIPT_TEXT);
  held.resolve(undefined);
  await expect(yours(page)).toBeVisible();
  expect(server.asked).toEqual(['A', 'B']);

  // Signed out, also with Back and Forward.
  server.viewer = null;
  await page.context().clearCookies({ name: 'bot-arena-signed-in' });
  await showAgain(page);
  await expect(notice(page)).toContainText('You’re signed out.');
  await expectNoSecrets(page);
  await page.goBack();
  await expect(heading(page)).toHaveText('Replays');
  await page.goForward();
  await expect(timeline(page)).toBeVisible();
  await expectNoSecrets(page);
  expect(server.asked).toEqual(['A', 'B']);
});

for (const [side, opponent] of [
  ['A', 'Sentry'],
  ['A', 'another player'],
  ['B', 'another player'],
] as const) {
  test(`a player practices the start of a match against ${opponent}, as bot ${side}`, async ({
    page,
  }) => {
    const them = opponent === 'Sentry' ? sentry : other;
    const today = { format: 1, name: SECRET, content: { type: 'text', text: 'loop { shoot }' } };
    await store(page, { today: JSON.stringify(today) });
    await serve(page, side === 'A' ? { A: me, B: them } : { A: them, B: me }, me);
    await open(page, ADDRESS);
    await expect(yours(page)).toContainText(
      opponent === 'Sentry'
        ? 'Practice is against Sentry, as in this match.'
        : 'Practice is against one of the game’s own bots, because other players’ scripts are private.',
    );
    await expect(yours(page).getByText('You start on the other side there')).toHaveCount(
      side === 'B' ? 1 : 0,
    );
    await practiceStart(page).dblclick();

    // The version that played, on its start. The script of today stays as it is.
    const panel = page.getByRole('form', { name: 'Practice match' });
    await expect(page).toHaveURL(/\/workshop\?script=/);
    await expect(page.locator('pre')).toContainText(SCRIPT_TEXT);
    await expect(panel.getByRole('textbox', { name: 'Seed' })).toHaveValue('000004');
    await expect(panel.getByRole('combobox', { name: 'Opponent' })).toHaveValue(
      opponent === 'Sentry' ? 'sentry' : 'charger',
    );
    expect((await stored(page))[`${KEY}today`]).toBe(JSON.stringify(today));
    // That's what “Run match” plays, so there is no other button for it.
    await expect(panel.getByRole('button', { name: 'Same start' })).toHaveCount(0);
    await panel.getByRole('button', { name: 'Run match', exact: true }).click();
    await expect(page.getByText('Practice match, seed 000004')).toBeVisible();

    await page.goBack();
    await expect(panel).toBeVisible();
    await page.goBack();
    await practiceStart(page).click();
    await expect(panel).toBeVisible();
    expect(Object.keys(await stored(page)).filter((key) => key.startsWith(KEY))).toHaveLength(2);
  });
}

test('the start of a match can’t be practiced by someone who didn’t play it', async ({ page }) => {
  const third: Player = { id: idOf(4), name: 'onlooker', builtIn: false };
  for (const [players, viewer] of [
    [{ A: other, B: third }, me],
    [{ A: other, B: sentry }, me],
    [{ A: me, B: other }, null],
  ] as const) {
    await page.unrouteAll();
    await serve(page, players, viewer);
    await open(page, ADDRESS);
    await expect(timeline(page)).toBeVisible();
    await expect(practiceStart(page)).toHaveCount(0);
    await expect(main(page)).not.toContainText('Practice is against');
  }
});

for (const [width, height] of [
  [1280, 720],
  [390, 844],
] as const) {
  test(`both ways to go on from a ranked match fit at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await serve(page, { A: other, B: me }, me);
    await open(page, ADDRESS);
    await expect(practiceStart(page)).toBeVisible();
    expect(await layoutProblems(page)).toEqual([]);
    expect(await textSmallerThan(page, 15)).toEqual([]);
  });
}

for (const name of [/^Edit/, 'Practice this start'])
  test(`a button “${String(name)}” that is older than the sign-in stores no script`, async ({
    page,
  }) => {
    const server = await serve(page, { A: me, B: other }, me);
    await open(page, ADDRESS);
    const button = yours(page).getByRole('button', { name });
    await expect(button).toBeVisible();
    server.viewer = other;
    // In one step, before the page hears about it.
    await button.evaluate((element: HTMLElement) => {
      document.cookie = 'bot-arena-signed-in=y; path=/';
      element.click();
    });
    await expect(header(page).getByRole('button', { name: 'kilovolt' })).toBeVisible();
    await expect(page).toHaveURL(ADDRESS);
    expect(Object.keys(await stored(page)).filter((key) => key.startsWith(KEY))).toEqual([]);
  });

test('without its trace, a match can still be watched, and says how to get the rest', async ({
  page,
}) => {
  const server = await serve(page, { A: me, B: sentry }, me);
  const what = 'This is the whole match, but without your and Sentry’s script';
  const refuse =
    (status: number, error: string, headers = {}) =>
    (route: Route) =>
      route.fulfill({ status, headers, json: { error } });
  for (const [refusal, words] of [
    [refuse(500, 'internal'), 'Something went wrong on the server.'],
    [refuse(429, 'rate-limited', { 'retry-after': '7' }), 'Wait 7 seconds, then try again.'],
    [(route: Route) => route.abort(), 'The server can’t be reached.'],
    [refuse(403, 'not-your-bot'), 'Something went wrong on the server.'],
  ] as const) {
    server.onTrace = refusal;
    await open(page, ADDRESS);
    await expect(notice(page)).toContainText(what);
    await expect(notice(page)).toContainText(words);
    await expect(sensors(page)).toHaveCount(0);
    await timeline(page).fill('3');
    await expect(page.getByText(/^Turn 3 of \d+$/)).toBeVisible();
  }
  // Only what is missing is asked for again, and the turn stays.
  server.onTrace = (route, bot) =>
    bot === 'A' ? route.abort() : route.fulfill({ json: server.traces[bot] });
  await again(page).click();
  await expect(notice(page)).toContainText('but without your script');
  await expect(notice(page)).toContainText('Tried again 1 time, without success.');
  await expect(page.getByRole('region', { name: 'Sentry’s script this turn' })).toBeVisible();
  server.onTrace = null;
  server.asked = [];
  await again(page).click();
  await expect(yours(page)).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
  await expect(page.getByText(/^Turn 3 of \d+$/)).toBeVisible();
  expect(server.asked).toEqual(['A']);
});

test('after the session ended, the match plays and says how to see the rest', async ({ page }) => {
  const server = await serve(page, { A: me, B: other }, null);
  const expectOffer = async () => {
    await expect(notice(page)).toContainText('You’re signed out.');
    await expect(notice(page).getByRole('link', { name: 'Sign in again' })).toBeVisible();
    await expect(timeline(page)).toBeVisible();
    await expect(yours(page)).toHaveCount(0);
  };
  // Before the page was opened.
  await pretendSession(page);
  await open(page, ADDRESS);
  await expectOffer();
  expect(server.asked).toEqual([]);

  // Between who it is and what they may see.
  server.viewer = me;
  server.onTrace = async (route) => {
    server.viewer = null;
    await route.fulfill({ status: 401, json: { error: 'signed-out' } });
  };
  await open(page, ADDRESS);
  await expectOffer();
  expect(server.asked).toEqual(['A']);
  // Someone who never signed in hears nothing about it.
  await page.context().clearCookies({ name: 'bot-arena-signed-in' });
  await open(page, ADDRESS);
  await expect(timeline(page)).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
});

test('trying again waits as long as the server asked for, and asks once', async ({ page }) => {
  await page.clock.install();
  const server = await serve(page, { A: me, B: other }, me);
  server.onTrace = (route) =>
    route.fulfill({
      status: 429,
      headers: { 'retry-after': '20' },
      json: { error: 'rate-limited' },
    });
  await open(page, ADDRESS);
  await expect(notice(page)).toContainText('Wait 20 seconds');
  await page.clock.pauseAt(Date.now() + 5_000);
  server.onTrace = null;
  await again(page).click();
  const busy = main(page).getByRole('button', { name: 'Trying again…' });
  await busy.click({ force: true });
  await page.clock.runFor(5_000);
  await expect(busy).toBeVisible();
  expect(server.asked).toEqual(['A']);
  await page.clock.runFor(20_000);
  await expect(yours(page)).toBeVisible();
  expect(server.asked).toEqual(['A', 'A']);
});

test('while an account can’t be reached, the match plays and says what may be missing', async ({
  page,
}) => {
  const server = await serve(page, { A: me, B: other }, me);
  await page.route('**/api/me', (route) => route.abort());
  await open(page, ADDRESS);
  await expect(timeline(page)).toBeVisible();
  await expect(notice(page)).toContainText('Your account can’t be reached.');
  expect(server.asked).toEqual([]);
  await again(page).focus();
  await page.keyboard.press('Enter');
  await expect(notice(page)).toContainText('Tried again 1 time, without success.');
  await expect(again(page)).toBeFocused();
  await page.unroute('**/api/me');
  await page.route('**/api/me', (route) => route.fulfill({ json: accountOf(me) }));
  await again(page).click();
  await expect(yours(page)).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
});

test('a match that isn’t there, or can’t be shown, says so', async ({ page }) => {
  const server = await serve(page, { A: me, B: other }, null);
  for (const address of ['nothing-here', '%3Cb%3E', '..%2F..%2Fapi', `${MATCH}0`, '🤖']) {
    await open(page, `/replays/ranked/${address}`);
    await expect(heading(page)).toHaveText('Replay not found');
    await expect(main(page)).toContainText('This address isn’t complete');
  }
  expect(server.matchesAsked).toBe(0);
  const answer = (status: number, error: string) => {
    server.onMatch = (route) => route.fulfill({ status, json: { error } });
  };
  answer(404, 'not-found');
  await open(page, ADDRESS);
  await expect(heading(page)).toHaveText('Replay not found');
  await expect(main(page)).toContainText('There’s no ranked match at this address.');
  await expect(main(page).getByRole('link', { name: 'See the leaderboard' })).toHaveAttribute(
    'href',
    '/leaderboard',
  );
  answer(500, 'replay-mismatch');
  await open(page, ADDRESS);
  await expect(main(page)).toContainText('it didn’t come out the same');
  server.onMatch = (route) => route.abort();
  await open(page, ADDRESS);
  await expect(heading(page)).toHaveText('The server can’t be reached');
  for (const tries of ['1 time', '2 times']) {
    await again(page).click();
    await expect(main(page).getByRole('status')).toHaveText(
      `Tried again ${tries}, without success.`,
    );
  }
  // Logs that fail their check: of another version, and one that contradicts itself.
  for (const [log, words] of [
    [{ ...server.match.log, logVersion: 99 }, /version/],
    [{ ...server.match.log, result: null }, /./],
  ] as const) {
    server.onMatch = (route) => route.fulfill({ json: { ...server.match, log } });
    await open(page, ADDRESS);
    await expect(heading(page)).toHaveText('This replay can’t be shown');
    await expect(main(page)).toContainText(words);
  }
  answer(500, 'internal');
  await open(page, ADDRESS);
  await expect(main(page)).toContainText('Something went wrong on the server.');
  server.onMatch = null;
  await again(page).click();
  await expect(timeline(page)).toBeVisible();
});

test('a match comes by itself once the server takes requests again', async ({ page }) => {
  await page.clock.install();
  const server = await serve(page, { A: me, B: other }, null);
  server.onMatch = (route) =>
    route.fulfill({
      status: 429,
      headers: { 'retry-after': '30' },
      json: { error: 'rate-limited' },
    });
  await open(page, ADDRESS);
  await expect(main(page)).toContainText('goes on by itself in 30 seconds');
  await page.clock.pauseAt(Date.now() + 5_000);
  server.onMatch = null;
  await page.clock.runFor(10_000);
  expect(server.matchesAsked).toBe(1);
  await page.clock.runFor(20_000);
  await expect(timeline(page)).toBeVisible();
});

const summaryOf = (index: number): MatchSummary => ({
  id: idOf(1000 + index),
  playedAt: new Date(Date.UTC(2026, 11, 22, 12) - index * 60_000).toISOString(),
  bot: index % 2 === 0 ? 'A' : 'B',
  opponent: index % 3 === 0 ? sentry : { ...other, name: `rival_${index}` },
  outcome: (['win', 'draw', 'loss'] as const)[index % 3] ?? 'win',
  reason: index % 3 === 1 ? 'turn-limit' : index === 5 ? 'destroyed-energy' : 'destroyed',
  turns: index % 3 === 1 ? 200 : 25,
});

/** A list of a player's matches, 20 at a time. */
async function serveList(page: Page, total: number) {
  const list = { total, asked: [] as string[], refuse: null as null | ((r: Route) => unknown) };
  await page.route('**/api/matches?*', async (route) => {
    const query = new URL(route.request().url()).searchParams;
    list.asked.push(`${query.get('player')} ${query.get('before') ?? 'newest'}`);
    if (list.refuse) {
      await list.refuse(route);
      return;
    }
    const all = Array.from({ length: list.total }, (_, index) => summaryOf(index));
    const start = all.findIndex(({ id }) => id === query.get('before')) + 1;
    const matches = all.slice(start, start + 20);
    await route.fulfill({ json: { matches, more: start + 20 < total } });
  });
  return list;
}
const ranked = (page: Page) => page.getByRole('table', { name: 'Ranked matches' });
const rows = (page: Page) =>
  ranked(page)
    .getByRole('row')
    .filter({ has: page.getByRole('cell') });

test('a player pages through their own ranked matches, the newest first', async ({ page }) => {
  await serve(page, { A: me, B: other }, me);
  const list = await serveList(page, 45);
  await open(page, '/replays');
  await expect(rows(page)).toHaveCount(20);
  await expect(rows(page).first()).toContainText('Sentry built-in bot');
  await expect(rows(page).nth(1)).toContainText('Draw at the turn limit');
  await expect(rows(page).nth(2)).toContainText('Loss on turn 25');
  await expect(rows(page).nth(2)).not.toContainText('energy');
  await expect(rows(page).nth(5)).toContainText('Loss on turn 25, with less energy');
  await expect(rows(page).nth(2)).toContainText(/Dec 2\d, 2026/);
  await expect(
    rows(page).nth(1).getByRole('link', { name: 'Watch the match against rival_1, Draw' }),
  ).toHaveAttribute('href', `/replays/ranked/${idOf(1001)}`);
  await expect(page.getByRole('heading', { name: 'Practice matches' })).toBeVisible();
  const [newest, older] = ['Newest', 'Older'].map((name) => page.getByRole('link', { name }));
  if (!newest || !older) throw new Error('unreachable');
  await expect(newest).toHaveAttribute('aria-disabled', 'true');
  // The link to the page that is open looks for new ones.
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Replays' })
    .click();
  await expect.poll(() => list.asked.length).toBe(2);
  await expect(rows(page)).toHaveCount(20);
  await older.click();
  await expect(page).toHaveURL(`/replays?before=${idOf(1019)}`);
  await expect(rows(page).first()).toContainText('rival_20');
  await expect(page.getByRole('heading', { name: 'Practice matches' })).toHaveCount(0);
  // From its top, for the keyboard too.
  await expect(heading(page)).toBeInViewport();
  await expect(main(page)).toBeFocused();
  await older.click();
  await expect(rows(page)).toHaveCount(5);
  await expect(older).toHaveAttribute('aria-disabled', 'true');
  await page.reload();
  await expect(rows(page)).toHaveCount(5);
  await page.goBack();
  await expect(rows(page).first()).toContainText('rival_20');
  await newest.click();
  await expect(page).toHaveURL('/replays');
  await expect(rows(page).first()).toContainText('Sentry');
  expect(new Set(list.asked.map((asked) => asked.split(' ')[0]))).toEqual(new Set([me.id]));

  for (const address of ['/replays', `/replays?before=${idOf(1019)}`]) {
    await open(page, address);
    for (const width of [1650, 1280, 820, 390]) {
      await page.setViewportSize({ width, height: 720 });
      expect(await layoutProblems(page), `${address} at ${width}`).toEqual([]);
    }
    expect(await textSmallerThan(page, 15)).toEqual([]);
    for (const link of await main(page).getByRole('link').all()) {
      expect((await boxOf(link)).height).toBeGreaterThanOrEqual(40);
    }
  }
});

test('the list of ranked matches says why it is empty or missing', async ({ page }) => {
  const server = await serve(page, { A: me, B: other }, null);
  const list = await serveList(page, 0);
  await open(page, '/replays');
  await expect(main(page)).toContainText('Sign in to see your ranked matches.');
  // An address of somebody's older page means nothing without a sign-in.
  await open(page, `/replays?before=${idOf(1019)}`);
  await expect(main(page).getByRole('link', { name: 'Sign in with Google' })).toBeVisible();
  expect(list.asked).toEqual([]);

  server.viewer = me;
  await pretendSession(page);
  await open(page, '/replays');
  await expect(main(page)).toContainText('You haven’t submitted a bot yet.');
  await expect(main(page).getByRole('link', { name: 'See your scripts' })).toBeVisible();
  const active = apiExamples.getMe.success.find(({ activeVersion }) => activeVersion);
  await page.route('**/api/me', (route) => route.fulfill({ json: active }));
  await open(page, '/replays');
  await expect(main(page)).toContainText('Your bot has no finished matches yet.');
  await open(page, `/replays?before=${idOf(1019)}`);
  await expect(main(page)).toContainText('You have no matches this far back.');
  const { length } = list.asked;
  await open(page, '/replays?before=../x');
  await expect(main(page)).toContainText('This address doesn’t lead to a page of your matches.');
  expect(list.asked).toHaveLength(length);
  await main(page).getByRole('link', { name: 'See the newest' }).click();
  await expect(page).toHaveURL('/replays');

  list.refuse = (route) => route.fulfill({ status: 500, json: { error: 'internal' } });
  await open(page, '/replays');
  await expect(notice(page)).toContainText('so your list can’t be shown');
  // The matches in this browser don't need the server.
  await expect(page.getByRole('heading', { name: 'Practice matches' })).toBeVisible();
  list.refuse = null;
  list.total = 3;
  await again(page).click();
  await expect(rows(page)).toHaveCount(3);
  await page.route('**/api/me', (route) => route.abort());
  await open(page, '/replays');
  await expect(main(page)).toContainText('Your account can’t be reached');
  await again(page).click();
  await expect(main(page)).toContainText('Tried again 1 time, without success.');
  await expect(main(page)).toContainText('Your account can’t be reached');
  await expect(again(page)).toBeFocused();
  await page.unroute('**/api/me');
  await page.route('**/api/me', (route) => route.fulfill({ json: accountOf(me) }));
  await again(page).click();
  await expect(rows(page)).toHaveCount(3);
});

test('a list that comes after someone else signed in never shows', async ({ page }) => {
  const server = await serve(page, { A: me, B: other }, me);
  const list = await serveList(page, 5);
  const held = Promise.withResolvers<undefined>();
  list.refuse = async (route) => {
    if (!route.request().url().includes(me.id)) {
      await route.fulfill({ json: { matches: [], more: false } });
      return;
    }
    await held.promise;
    await route
      .fulfill({ json: { matches: [summaryOf(1), summaryOf(2)], more: false } })
      .catch(() => undefined);
  };
  await hearNothing(page);
  await page.goto('/replays');
  await expect.poll(() => list.asked.length).toBe(1);
  server.viewer = { id: idOf(9), name: 'third', builtIn: false };
  await pretendSession(page, 'y');
  const seen = await watchTexts(page);
  held.resolve(undefined);
  await expect(main(page)).toContainText('You haven’t submitted a bot yet.');
  expect(seen.filter((text) => text.includes('rival'))).toEqual([]);
  expect(list.asked).toEqual([`${me.id} newest`, `${idOf(9)} newest`]);
});

test.describe('with a real server', () => {
  test.skip(!hasDatabase, 'DATABASE_URL is not set');

  test('the API gives each viewer what the page needs, and no more', async ({ page }) => {
    const [owner, rival] = [
      await addEntrant({ botName: SECRET, script: submitted }),
      await addEntrant({ botName: 'Codename Yak' }),
    ];
    const [first = '', second = ''] = await addSeries(owner, rival);
    // Another version since, which isn't what played.
    await submitAs(owner.id, 2, 'Codename Later', builtInPrograms.charger);
    const traces: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/trace')) traces.push(request.url());
    });
    await page.goto(`/replays/ranked/${first}`);
    await expect(timeline(page)).toBeVisible();
    await expectNoSecrets(page);
    expect(traces).toEqual([]);

    await signIn(page, owner.account);
    // Signing in leads back to the match.
    await expect(page).toHaveURL(`/replays/ranked/${first}`);
    await expect(yours(page).locator('pre')).toContainText(SCRIPT_TEXT);
    await expect(yours(page)).toContainText('This is version 1, as you submitted it.');
    // Bot B in the second match.
    await open(page, `/replays/ranked/${second}`);
    await expect(yours(page).locator('pre')).toContainText(SCRIPT_TEXT);
    expect(traces.map((url) => url.slice(-1))).toEqual(['A', 'B']);

    // The opponent signs in from another tab, and sees their own script instead.
    await changeAccount(page, rival.account);
    await showAgain(page);
    await expect(header(page).getByRole('button', { name: rival.name })).toBeVisible();
    await expect(yours(page).locator('pre')).toContainText('if scan is enemy');
    const all = await allOf(page);
    expect(all).not.toContain(SECRET);
    expect(all).not.toContain(SCRIPT_TEXT);
  });

  test('a player finds their matches in the list and watches one', async ({ page }) => {
    const player = await addEntrant();
    const oldest = await addSeries(player, await builtIn('hunter'), new Date(Date.now() - 60_000));
    const newer = await addSeries(player, await builtIn('sentry'), new Date(Date.now() - 30_000));
    const newest = await addSeries(player, await builtIn('charger'));
    await page.goto('/replays');
    await signIn(page, player.account);
    await expect(rows(page)).toHaveCount(20);
    const links = rows(page).getByRole('link');
    const addresses = () =>
      links.evaluateAll((all) => all.map((link) => link.getAttribute('href')));
    // A ranking of another test can have chosen this player too, so there can be more than these.
    const stored = [newest, newer, oldest].map((ids) => ids.map((id) => `/replays/ranked/${id}`));
    const listed = await addresses();
    const older = page.getByRole('link', { name: 'Older' });
    while ((await older.getAttribute('aria-disabled')) === null) {
      const { length } = listed;
      await older.click();
      await expect.poll(async () => (await addresses())[0]).not.toBe(listed[length - 20]);
      await expect(page.getByRole('table')).toHaveAttribute('aria-busy', 'false');
      listed.push(...((await addresses()) as string[]));
    }
    // Each once, also across pages, and the newest series first.
    expect(new Set(listed).size).toBe(listed.length);
    const known = listed.filter((address) => stored.flat().includes(address ?? ''));
    expect(known).toHaveLength(30);
    for (const [index, series] of stored.entries()) {
      expect(known.slice(index * 10, index * 10 + 10).sort()).toEqual(series.toSorted());
    }
    const first = await links.first().getAttribute('href');
    await links.first().click();
    await expect(yours(page)).toBeVisible();
    await page.goBack();
    await expect(links.first()).toHaveAttribute('href', first ?? '');
  });
});
