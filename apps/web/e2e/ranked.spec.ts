// The submit screen, and what a version's address shows: its ranking and then its results. The
// words for every result are in `src/ranked/words.test.ts`.
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import type { Program, Version } from '../../../packages/contracts/src/index.ts';
import { apiExamples } from '../../../packages/contracts/fixtures/index.ts';
import { builtInPrograms, parseScript } from '../../../packages/script/src/index.ts';
import { answer, header, newName, pretend, signIn, signInButton } from './accounts.ts';
import { put } from './challenges.ts';
import { hasDatabase, query } from './database.ts';
import {
  boxOf,
  KEY,
  layoutProblems,
  open,
  openStill,
  store,
  stored,
  textSmallerThan,
} from './page.ts';

const heading = (page: Page) => page.getByRole('heading', { level: 1 });
const code = (page: Page) => page.locator('.cm-content');
const toSubmit = (page: Page) => page.getByRole('button', { name: 'Submit to ranked play' });
const signInHere = (page: Page) =>
  page.getByRole('link', { name: 'Sign in with Google to submit' });
const nameField = (page: Page) =>
  page.getByRole('textbox', { name: 'Display name on the leaderboard' });
const message = (page: Page) => page.getByRole('main').getByRole('alert').filter({ hasText: /./ });
const improve = (page: Page) => page.getByRole('button', { name: 'Improve this bot' });

const submitAgain = (page: Page) => page.getByRole('button', { name: 'Submit it again' });

/** For results that the server really has to play for. Many tests at once share its processor. */
const finished = { timeout: 60_000 };

const textScript = (name: string, text: string) =>
  JSON.stringify({ format: 1, name, content: { type: 'text', text } });
const submitAddress = '/workshop/submit?script=a';

/** Changes a script as another tab does. */
async function elsewhere(page: Page, id: string, data: string) {
  const other = await page.context().newPage();
  await other.goto('/fonts/barlow-OFL.txt');
  await other.evaluate(
    ([key, value]) => {
      localStorage.setItem(key, value);
    },
    [KEY + id, data] as const,
  );
  await other.close();
}

/** Makes a player who has a name, and returns their account at the fake Google. */
async function newPlayer(name = newName()) {
  const account = randomUUID();
  await query('insert into players (google_subject, name) values ($1, $2)', [account, name]);
  return { account, name };
}

/** What a player has submitted, from the first to the last. */
const versionsOf = (account: string) =>
  query(
    `select versions.id, bot_name, script from versions join players on players.id = player_id
     where google_subject = $1 order by number`,
    [account],
  ) as Promise<{ id: string; bot_name: string; script: Program }[]>;

/** Stores versions as if they had been submitted just now. */
async function addVersions(account: string, count: number, status: string, script: Program) {
  const statement = `
    with stored as (
      insert into versions (player_id, number, bot_name, script, active)
      select players.id, step, 'Earlier', $3, step = $2 from players, generate_series(1, $2) step
      where google_subject = $1 returning id)
    insert into ranking_runs (version_id, status, heartbeat_at)
    select id, $4, now() + interval '1 hour' from stored`;
  await query(statement, [account, count, JSON.stringify(script), status]);
}

test.describe('with a database', () => {
  test.skip(!hasDatabase, 'DATABASE_URL is not set');

  test('a new player submits their edited script, and only they see its results', async ({
    page,
    browser,
  }) => {
    const account = randomUUID();
    const taken = await newPlayer();
    const secret = 'Secret plan';
    const posted: string[] = [];
    const public_: string[] = [];
    page.on('request', (request) => {
      public_.push(request.url());
      if (request.method() === 'POST') posted.push(new URL(request.url()).pathname);
    });
    page.on('console', (entry) => public_.push(entry.text()));
    const noteTitle = async () => public_.push(await page.title(), page.url());

    await store(page, { a: textScript(secret, 'move') });
    await open(page, '/workshop?script=a');
    await code(page).click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('loop { shoot turn left } # mine');
    await toSubmit(page).click();
    await expect(page).toHaveURL(submitAddress);
    await expect(heading(page)).toHaveText(`Submit ${secret} to ranked play`);
    const checks = page.getByRole('main').getByRole('listitem');
    await expect(checks.nth(0)).toHaveText('No errors in the script');
    await expect(checks.nth(1)).toHaveText(
      'Within the limits: 3 of 500 nodes, 1 of 10 levels deep',
    );
    const [saved] = Object.values(await stored(page));
    await noteTitle();

    await signInHere(page).click();
    await answer(page, account);
    await expect(page).toHaveURL(submitAddress);
    await expect(checks.nth(1)).toContainText('3 of 500 nodes');
    expect(await stored(page)).toEqual({ [`${KEY}a`]: saved });
    // Coming back submits nothing, and neither does a reload.
    await page.reload();
    await expect(nameField(page)).toBeVisible();
    expect(posted).toEqual([]);

    const submit = page.getByRole('button', { name: 'Save name and submit' });
    for (const [typed, reason] of [
      ['', 'Type a name.'],
      ['two words', 'Use only the letters A to Z'],
      ['sentry', '“sentry” belongs to a built-in bot.'],
      [taken.name, `“${taken.name}” is already taken.`],
    ] as const) {
      await nameField(page).fill(typed);
      await submit.click();
      await expect(nameField(page)).toHaveAccessibleDescription(new RegExp(reason));
      await expect(nameField(page)).toBeFocused();
    }
    expect(posted).toEqual([]);
    const name = newName();
    await nameField(page).fill(name);
    await page.keyboard.press('Enter');

    await expect(page).toHaveURL(/\/ranked\/[\da-f-]{36}$/);
    await expect(heading(page)).toHaveText(/^Secret plan (climbed|dropped|stayed)/, finished);
    await expect(header(page).getByRole('button', { name })).toBeVisible();
    await noteTitle();
    const script = parseScript('loop { shoot turn left }').program;
    expect(await versionsOf(account)).toMatchObject([{ bot_name: secret, script }]);
    const address = page.url();
    const result = await heading(page).innerText();
    await page.reload();
    await expect(heading(page)).toHaveText(result);
    // It was news to the player who waited for it, but it isn't after a reload.
    await expect(page.getByRole('main').getByRole('status').first()).toHaveText('');
    // Back submits nothing, and the button there doesn't do it again unasked.
    await page.goBack();
    await expect(heading(page)).toHaveText(`Submit ${secret} to ranked play`);
    await toSubmit(page).click();
    await expect(message(page)).toContainText('already exactly this script, as version 1');
    await page.goForward();
    await expect(heading(page)).toHaveText(result);
    await improve(page).click();
    await expect(page).toHaveURL('/workshop?script=a');
    expect(posted).toEqual(['/api/versions']);
    const words = public_.join('\n');
    expect(words).not.toMatch(/secret|shoot|mine/i);
    expect(Object.keys(await stored(page))).toEqual([`${KEY}a`]);

    // The same player elsewhere, and then someone else on that computer.
    const elsewhere = await browser.newContext();
    const visit = await elsewhere.newPage();
    await visit.goto(address);
    await expect(heading(visit)).toHaveText('Sign in to see this');
    await visit.getByRole('link', { name: 'Sign in with Google' }).click();
    await answer(visit, account);
    await expect(heading(visit)).toHaveText(result);
    await expect(visit.getByRole('main').getByRole('status').first()).toHaveText('');
    expect(await stored(visit)).toEqual({});
    // There the script comes from the version, once and only if it's asked for.
    for (let time = 0; time < 2; time += 1) {
      await improve(visit).click();
      await expect(visit.getByText('Block script, saved in this browser').first()).toBeVisible();
      expect(Object.keys(await stored(visit))).toHaveLength(1);
      await visit.goBack();
      await expect(heading(visit)).toHaveText(result);
    }
    await header(visit).getByRole('button', { name }).click();
    await visit.getByRole('button', { name: 'Sign out' }).click();
    await expect(heading(visit)).toHaveText('Sign in to see this');
    await expect(visit.getByRole('main')).not.toContainText('Secret');
    await signIn(visit);
    await expect(heading(visit)).toHaveText('Version not found');
    await expect(visit).toHaveTitle('Version not found · Bot Arena');
    await elsewhere.close();
  });

  test('a failed sign-in leads back to the same script, even if another tab changed it', async ({
    page,
  }) => {
    const { account } = await newPlayer();
    await store(page, { a: textScript('Mine', 'shoot') });
    await open(page, '/workshop?script=a');
    await toSubmit(page).click();
    for (const [how, reason] of [
      ['cancelled', 'You cancelled signing in'],
      ['refused-code', 'Signing in didn’t work'],
    ] as const) {
      await signInHere(page).click();
      await answer(page, account, how);
      await expect(page.getByRole('alert').filter({ hasText: reason })).toBeVisible();
      await expect(page).toHaveURL(submitAddress);
      await expect(page.getByText('1 of 500 nodes, 0 of 10')).toBeVisible();
    }

    await signInHere(page).click();
    await expect(heading(page)).toHaveText('Fake Google');
    await elsewhere(page, 'a', textScript('Theirs', 'move move'));
    await answer(page, account);
    await expect(page.getByText('1 of 500 nodes, 0 of 10')).toBeVisible();
    await expect(page.getByText('The script saved in this browser is different')).toBeVisible();
    await toSubmit(page).click();
    await expect(heading(page)).toHaveText(/^Mine/, finished);
    expect(await versionsOf(account)).toMatchObject([
      { bot_name: 'Mine', script: { body: [{ type: 'shoot' }] } },
    ]);

    // The other one, if that's what the player wants.
    await open(page, '/workshop?script=a');
    await toSubmit(page).click();
    await elsewhere(page, 'a', textScript('Last', 'move'));
    await expect(heading(page)).toHaveText(/^Submit Theirs/);
    await page.getByRole('button', { name: 'Use the saved one' }).click();
    await expect(heading(page)).toHaveText(/^Submit Last/);
    await page.getByRole('link', { name: 'Keep editing' }).click();
    await expect(code(page)).toHaveText('move');
  });

  test('a script that can’t be saved is submitted from its own tab, as it is there', async ({
    page,
    context,
  }) => {
    const { account } = await newPlayer();
    // An older version is saved, which mustn't take its place.
    await store(page, { a: textScript('Mine', 'move') });
    await page.addInitScript(() => {
      Storage.prototype.setItem = () => {
        throw new DOMException('Full', 'QuotaExceededError');
      };
    });
    await open(page, '/workshop?script=a');
    await code(page).click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('shoot shoot');
    await toSubmit(page).click();
    await expect(page.getByText('2 of 500 nodes')).toBeVisible();
    await expect(page.getByText('This browser has no room left for the game')).toBeVisible();

    const opened = context.waitForEvent('page');
    await signInHere(page).click();
    const other = await opened;
    await answer(other, account);
    await expect(heading(other)).toHaveText('You’re signed in');
    await expect(other.getByRole('main')).toContainText('Go back to that tab to submit it.');
    await other.close();
    await toSubmit(page).dblclick();
    await expect(heading(page)).toHaveText(/^Mine (climbed|dropped|stayed)/, finished);
    expect(await versionsOf(account)).toMatchObject([
      { script: parseScript('shoot shoot').program },
    ]);
  });

  test('a lost answer, a second tab and a second try all lead to the one version', async ({
    page,
    context,
  }) => {
    const { account } = await newPlayer();
    await store(page, { a: textScript('Mine', 'shoot') });
    await page.goto(submitAddress);
    await signIn(page, account);
    const other = await context.newPage();
    await open(other, submitAddress);
    // The server stores it, but its answer never arrives.
    await page.route('**/api/versions', async (route) => {
      await route.fetch();
      await route.abort();
    });
    await toSubmit(page).click();
    await expect(message(page)).toContainText('No answer came back');
    await page.unroute('**/api/versions');
    const [version] = await versionsOf(account);
    const status = () =>
      query('select status from ranking_runs where version_id = $1', [version?.id]);
    await expect.poll(status, finished).toEqual([{ status: 'ranked' }]);

    await toSubmit(page).click();
    await expect(page).toHaveURL(`/ranked/${version?.id}`);
    // This one didn't know. It's told before it submits the same again.
    await toSubmit(other).click();
    await expect(message(other)).toContainText('already exactly this script, as version 1');
    expect(await versionsOf(account)).toHaveLength(1);
    await submitAgain(other).click();
    await expect(other).toHaveURL(/\/ranked\//);
    expect(await versionsOf(account)).toHaveLength(2);
  });

  test('a second click or a held key submits nothing that the player wasn’t asked about', async ({
    page,
  }) => {
    const { account } = await newPlayer();
    await store(page, { a: textScript('Mine', 'shoot') });
    await page.goto(submitAddress);
    await signIn(page, account);
    await toSubmit(page).click();
    // The run can be over before the page asks for the first time. It's said all the same.
    const spoken = page.getByRole('main').getByRole('status').first();
    await expect(spoken).toHaveText(
      /^The ranking is done\. Mine (climbed|dropped|stayed)/,
      finished,
    );
    await page.goBack();
    await expect(message(page)).toHaveCount(0);

    const box = await boxOf(toSubmit(page));
    const [x, y] = [box.x + 20, box.y + 20];
    const warning = message(page).filter({ hasText: 'already exactly this script' });
    // Slowly enough that the first click has done everything it does.
    for (let click = 0; click < 3; click += 1) {
      const asked = page.waitForResponse('**/api/me');
      await page.mouse.click(x, y);
      await asked;
      await expect(warning).toBeVisible();
      await expect(toSubmit(page)).toBeEnabled();
    }
    const doubled = page.waitForResponse('**/api/me');
    await page.mouse.dblclick(x, y);
    await doubled;
    await expect(warning).toBeVisible();
    await expect(toSubmit(page)).toBeEnabled();
    await toSubmit(page).focus();
    let asked = 0;
    page.on('request', (request) => (asked += Number(request.url().endsWith('/api/me'))));
    // Each further `down` is a repeat, as with a key that is held.
    for (let press = 0; press < 5; press += 1) {
      const answered = press === 0 ? page.waitForResponse('**/api/me') : null;
      await page.keyboard.down('Enter');
      await answered;
      await expect(warning).toBeVisible();
      await expect(toSubmit(page)).toBeEnabled();
    }
    await page.keyboard.up('Enter');
    expect(asked).toBe(1);
    expect(await versionsOf(account)).toHaveLength(1);

    // With the keyboard, it's two steps on from the button.
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'See how it did' }).first()).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(submitAgain(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/ranked\//);
    await expect(spoken).toHaveText(/^The ranking is done\./, finished);
    const versions = await versionsOf(account);
    expect(versions).toHaveLength(2);
    // Opened from a link, it's no news.
    await page.goBack();
    await toSubmit(page).click();
    await message(page).getByRole('link', { name: 'See how it did' }).click();
    await expect(heading(page)).toHaveText(/^Mine (climbed|dropped|stayed)/, finished);
    await expect(spoken).toHaveText('');
  });

  test('a run in progress, the daily limit and an expired session each say so', async ({
    page,
  }) => {
    const { account } = await newPlayer();
    await store(page, { a: textScript('Mine', 'shoot') });
    await page.goto(submitAddress);
    await signIn(page, account);
    await addVersions(account, 10, 'ranking', builtInPrograms.sentry);
    await toSubmit(page).click();
    await expect(message(page)).toContainText('Another version of yours is still being ranked');
    const [last] = (await versionsOf(account)).slice(-1);
    const link = message(page).getByRole('link', { name: 'Watch its progress' });
    await expect(link).toHaveAttribute('href', `/ranked/${last?.id}`);

    await query(
      `update ranking_runs set status = 'failed' where version_id in
        (select versions.id from versions join players on players.id = player_id
         where google_subject = $1)`,
      [account],
    );
    await toSubmit(page).click();
    await expect(message(page)).toContainText('You’ve submitted 10 versions today');
    const midnight = new Date(new Date().setUTCHours(24, 0, 0, 0));
    const reset = midnight.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    await expect(message(page)).toContainText(`You can submit again at ${reset} to`);

    await query(
      'delete from sessions where player_id = (select id from players where google_subject = $1)',
      [account],
    );
    await toSubmit(page).click();
    await expect(message(page)).toContainText('Your session has expired');
    // The button that was used is gone.
    await expect(
      page
        .locator('[tabindex="-1"]')
        .filter({ has: signInHere(page) })
        .last(),
    ).toBeFocused();
    await expect(signInHere(page)).toBeVisible();
    await expect(signInButton(page)).toBeVisible();
    expect(await stored(page)).toEqual({ [`${KEY}a`]: textScript('Mine', 'shoot') });
    expect(await versionsOf(account)).toHaveLength(10);
  });

  test('a ranking that failed goes on with a retry', async ({ page }) => {
    const { account } = await newPlayer();
    await addVersions(account, 1, 'failed', builtInPrograms.hunter);
    const [version] = await versionsOf(account);
    await page.goto(`/ranked/${version?.id}`);
    await signIn(page, account);
    await expect(heading(page)).toHaveText('The ranking of Earlier stopped');
    await page.route('**/retry', (route) => route.abort());
    const again = page.getByRole('button', { name: 'Try again' });
    await again.click();
    await expect(message(page)).toContainText('The server can’t be reached');
    await page.unroute('**/retry');
    await again.click();
    await expect(heading(page)).toHaveText(/^Earlier (climbed|dropped|stayed)/, finished);
    // The button that was used is gone.
    await expect(
      page
        .locator('[tabindex="-1"]')
        .filter({ has: heading(page) })
        .last(),
    ).toBeFocused();
    expect(await versionsOf(account)).toHaveLength(1);
  });

  for (const isTold of [true, false])
    test(`a script is never submitted for someone who signed in meanwhile, ${isTold ? 'which the tab is told' : 'which nothing tells the tab'}`, async ({
      page,
      context,
    }) => {
      const [first, second] = [await newPlayer(), await newPlayer()];
      await store(page, { a: textScript('Mine', 'shoot') });
      if (!isTold) {
        await page.addInitScript(() => {
          Object.defineProperty(window, 'cookieStore', { value: undefined });
        });
      }
      await page.goto(submitAddress);
      await signIn(page, first.account);
      const other = await context.newPage();
      await open(other, '/replays');
      // The page asks who it is, and the answer takes until someone else has signed in.
      const asked = Promise.withResolvers<undefined>();
      const held = Promise.withResolvers<undefined>();
      await page.route(
        '**/api/me',
        async (route) => {
          const response = await route.fetch();
          asked.resolve(undefined);
          await held.promise;
          await route.fulfill({ response });
        },
        { times: 1 },
      );
      await toSubmit(page).click();
      await asked.promise;
      await header(other).getByRole('button').click();
      await other.getByRole('button', { name: 'Sign out' }).click();
      await signIn(other, second.account);
      held.resolve(undefined);
      await expect(message(page)).toContainText('Who is signed in to this browser has changed');
      await expect(page.getByRole('heading', { name: `Submit as ${second.name}` })).toBeVisible();
      await expect(page.locator('body')).not.toContainText(first.name);
      expect(await versionsOf(first.account)).toEqual([]);
      expect(await versionsOf(second.account)).toEqual([]);
    });

  for (const button of ['Improve this bot', 'Try again'])
    test(`“${button}” does nothing for someone who signed in meanwhile`, async ({
      page,
      context,
    }) => {
      const { account } = await newPlayer();
      await addVersions(account, 1, 'failed', builtInPrograms.hunter);
      const [version] = await versionsOf(account);
      // As in a browser that can't tell a page about a change of its cookies.
      await page.addInitScript(() => {
        Object.defineProperty(window, 'cookieStore', { value: undefined });
      });
      await page.goto(`/ranked/${version?.id}`);
      await signIn(page, account);
      await expect(heading(page)).toContainText('Earlier');
      const other = await context.newPage();
      await open(other, '/replays');
      await header(other).getByRole('button').click();
      await other.getByRole('button', { name: 'Sign out' }).click();
      await signIn(other);
      await expect(heading(page)).toContainText('Earlier');
      const posted: string[] = [];
      page.on('request', (request) => {
        if (request.method() === 'POST') posted.push(request.url());
      });
      await page.getByRole('button', { name: button }).click();
      await expect(heading(page)).toHaveText('Version not found');
      expect(await stored(page)).toEqual({});
      expect(posted).toEqual([]);
    });

  test('results go when someone else signs in, also in a window that nobody touches', async ({
    page,
    context,
  }) => {
    const { account } = await newPlayer();
    await addVersions(account, 1, 'failed', builtInPrograms.hunter);
    const [version] = await versionsOf(account);
    await page.goto(`/ranked/${version?.id}`);
    await signIn(page, account);
    await expect(heading(page)).toContainText('Earlier');
    const other = await context.newPage();
    await open(other, '/replays');
    await header(other).getByRole('button').click();
    await other.getByRole('button', { name: 'Sign out' }).click();
    await expect(heading(page)).toHaveText('Sign in to see this');
    await signIn(other);
    await expect(heading(page)).toHaveText('Version not found');
    await expect(page.getByRole('main')).not.toContainText('Earlier');
  });
});

const [waiting, halfway, ranked, failed] = apiExamples.getVersion.success as [
  Version,
  Version,
  Version,
  Version,
];
if (ranked.ranking.status !== 'ranked') throw new Error('The example has changed');
const address = `/ranked/${ranked.id}`;
/** The same results, but energy decided the first series' matches 1 and 4. */
const withEnergy: Version = {
  ...ranked,
  ranking: {
    ...ranked.ranking,
    series: ranked.ranking.series.map((one, place) => ({
      ...one,
      matches: one.matches.map((match, index) =>
        place === 0 && (index === 0 || index === 3) ? { ...match, byEnergy: true as const } : match,
      ),
    })),
  },
};
const loss: Version = {
  ...ranked,
  number: 3,
  ranking: {
    ...ranked.ranking,
    matchesPlayed: 20,
    matchesWon: 8,
    ratingBefore: 1220,
    ratingAfter: 1204,
    rank: 12,
    series: [ranked.ranking.series[2], ranked.ranking.series[4]].flatMap((one) =>
      one ? [{ ...one, ratingChange: -8 }] : [],
    ),
  },
};

test('progress goes on through a reload and a server that is away, and is said once', async ({
  page,
}) => {
  let now: Version | null = waiting;
  let asked = 0;
  await pretend(page, {
    version: () => {
      asked += 1;
      return now;
    },
  });
  await open(page, address);
  await expect(heading(page)).toHaveText('Ranking Hunter');
  await expect(page).toHaveTitle('Ranking · Bot Arena');
  const bar = page.getByRole('progressbar', { name: 'Matches played' });
  await expect(bar).toHaveAttribute('aria-valuetext', 'Choosing opponents…');
  await expect(bar).not.toHaveAttribute('aria-valuenow');
  const spoken = page.getByRole('main').getByRole('status').first();
  await expect(spoken).toHaveText('');

  now = halfway;
  await expect(bar).toHaveAttribute('aria-valuenow', '23');
  await expect(spoken).toHaveText('Playing 50 matches.');
  // What has been played already is turned over at the end.
  await expect(page.getByRole('row')).toHaveCount(0);
  await page.reload();
  await expect(bar).toHaveAttribute('aria-valuenow', '23');

  now = null;
  await expect(page.getByText('The server can’t be reached right now.')).toBeVisible();
  await expect(bar).toHaveAttribute('aria-valuenow', '23');
  await page.reload();
  await expect(heading(page)).toHaveText('The server can’t be reached');
  now = halfway;
  await page.getByRole('button', { name: 'Try now' }).click();
  // Nothing moves for a while, as when the server has to pick the run up again.
  await expect(page.getByText('taking a little longer than usual')).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByRole('alert')).toBeHidden();

  now = ranked;
  await expect(heading(page)).toHaveText('Hunter climbed to 1220', finished);
  await expect(spoken).toHaveText('The ranking is done. Hunter climbed to 1220.');
  await expect(page).toHaveTitle('Ranked results · Bot Arena');
  const last = asked;
  await page.getByRole('link', { name: 'Replays' }).click();
  await expect(heading(page)).toHaveText('Replays');
  expect(asked).toBe(last);
});

test('a retry that fails again is news too, on a page that opened with a failure', async ({
  page,
}) => {
  let version = failed;
  await pretend(page, { version: () => version });
  await page.route('**/retry', (route) => {
    version = halfway;
    return route.fulfill({ json: halfway });
  });
  await open(page, address);
  const spoken = page.getByRole('main').getByRole('status').first();
  await expect(heading(page)).toHaveText('The ranking of Hunter stopped');
  await expect(spoken).toHaveText('');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(spoken).toHaveText('Playing 50 matches.');
  version = failed;
  await expect(heading(page)).toHaveText('The ranking of Hunter stopped');
  await expect(spoken).toHaveText('The ranking stopped before it was done.');
});

test('too many requests have their own words, and a server that is down is asked less and less', async ({
  page,
}) => {
  await pretend(page);
  await page.route('**/api/versions/*', (route) =>
    route.fulfill({
      status: 429,
      json: { error: 'rate-limited' },
      headers: { 'retry-after': '60' },
    }),
  );
  await open(page, address);
  await expect(heading(page)).toHaveText('The ranking comes in a moment');

  // The account, on a clock that stands still once the page is there, except where the test moves it.
  await page.clock.install();
  await page.addInitScript(() => {
    const fetch = window.fetch.bind(window);
    const asked: number[] = [];
    Object.assign(window, { asked });
    window.fetch = (...request) => {
      if (request[0] === '/api/me') asked.push(Date.now());
      return fetch(...request);
    };
  });
  await page.route('**/api/me', (route) => route.abort());
  await page.reload();
  await expect(heading(page)).toHaveText('The server can’t be reached');
  await page.clock.pauseAt(Date.now() + 60_000);
  const times = () => page.evaluate(() => (window as unknown as { asked: number[] }).asked);
  const pauses = [1_000, 2_000, 4_000, 8_000, 15_000];
  while ((await times()).length <= pauses.length) await page.clock.runFor(500);
  // The clock can move while an answer is on its way, so each is at least this long.
  const all = await times();
  for (const [index, pause] of pauses.entries()) {
    expect((all[index + 1] ?? 0) - (all[index] ?? 0)).toBeGreaterThanOrEqual(pause);
  }
});

test('the results say what a table says, to everyone', async ({ page }) => {
  let version = ranked;
  await pretend(page, { version: () => version });
  await open(page, address);
  await expect(page.getByRole('main')).toContainText(
    'Version 1: 28 wins, 6 draws, 16 losses in 50 matches. Its rating went from 1200 to 1220, which puts you in 9th place.',
  );
  const row = (name: string) => page.getByRole('row').filter({ hasText: name });
  await expect(row('rustbelt').getByRole('cell').nth(2)).toHaveText('4 of 10');
  await expect(row('rustbelt').getByRole('cell').nth(3)).toHaveText('−2.3');
  await expect(row('loopback').getByRole('cell').nth(3)).toHaveText('+8.0');
  await expect(page.getByText('Select any match to watch it. W is a win')).toBeVisible();
  const marks = row('kilovolt').getByRole('link');
  await expect(marks).toHaveText('WWDLWWLWLW'.split(''));
  await expect(marks.nth(2)).toHaveAccessibleName('Match 3 against kilovolt: Draw');
  // Every match of the version has a name and an address of its own.
  const all = await page
    .getByRole('table')
    .getByRole('link')
    .evaluateAll((links) =>
      links.map((link) => [link.getAttribute('aria-label'), link.getAttribute('href')]),
    );
  const matches = ranked.ranking.status === 'ranked' ? ranked.ranking.series : [];
  expect(all.map(([, href]) => href)).toEqual(
    matches.flatMap((one) => one.matches.map(({ id }) => `/replays/ranked/${id}`)),
  );
  expect(new Set(all.map(([name]) => name)).size).toBe(50);
  // Until energy decides one, nothing mentions it.
  await expect(page.getByRole('main')).not.toContainText('energy');
  version = withEnergy;
  await page.reload();
  await expect(page.getByRole('main')).toContainText(
    'Energy decided 2 of these: both bots had equal health, and the one that had taken more energy won.',
  );
  await expect(marks.nth(0)).toHaveAccessibleName(
    'Match 1 against kilovolt: Win, with more energy',
  );
  await expect(marks.nth(3)).toHaveAccessibleName(
    'Match 4 against kilovolt: Loss, with less energy',
  );
  expect(await layoutProblems(page)).toEqual([]);
  const board = page.getByRole('link', { name: 'See the leaderboard' });
  await expect(board).toHaveAttribute('href', '/leaderboard');

  version = loss;
  await page.reload();
  await expect(heading(page)).toHaveText('Hunter dropped to 1204');
  await expect(page.getByText('There were only 2 other bots to play')).toBeVisible();
  // 12th place is on the second page. An older version's place says nothing about today.
  await expect(board).toHaveAttribute('href', '/leaderboard?page=2');
  version = { ...loss, active: false };
  await page.reload();
  await expect(heading(page)).toHaveText('Hunter dropped to 1204');
  await expect(board).toHaveAttribute('href', '/leaderboard');

  // The game's own bots are told from players in words.
  const [first, ...others] = matches;
  if (ranked.ranking.status !== 'ranked' || !first) throw new Error('The example has changed');
  const opponent = { ...first.opponent, name: 'Sentry', builtIn: true };
  version = {
    ...ranked,
    ranking: { ...ranked.ranking, series: [{ ...first, opponent }, ...others] },
  };
  await page.reload();
  await expect(page.getByRole('rowheader', { name: 'Sentry' })).toHaveText('Sentry built-in bot');
  await expect(page.getByText('built-in bot')).toHaveCount(1);
});

test('every state fits, at every width', async ({ page }) => {
  const long: Version = {
    ...ranked,
    botName: 'W'.repeat(40),
    ranking: {
      ...ranked.ranking,
      series: ranked.ranking.series.map((one) => ({
        ...one,
        opponent: { ...one.opponent, name: 'W'.repeat(20), builtIn: true },
      })),
    },
  };
  let version: Version = ranked;
  await store(page, {
    a: textScript('Hunter', 'shoot'),
    b: textScript('W'.repeat(40), 'shoot'),
    c: textScript('Broken', 'mvoe'),
  });
  const check = async (state: string) => {
    for (const width of [1650, 1280, 1024, 935, 390]) {
      await page.setViewportSize({ width, height: 720 });
      await page.evaluate(() => {
        scrollTo(0, 0);
      });
      expect(await layoutProblems(page), `${state} at ${width}`).toEqual([]);
    }
    expect(await textSmallerThan(page, 15), state).toEqual([]);
    // Now at 390, each match is still big enough for a finger.
    for (const mark of await page.getByRole('table').getByRole('link').all()) {
      const { width, height } = await boxOf(mark);
      expect(Math.min(width, height), state).toBeGreaterThanOrEqual(44);
    }
  };
  await open(page, submitAddress);
  await check('signed out');
  await pretend(page, { version: () => version });
  for (const [state, shown] of Object.entries({ halfway, ranked, loss, failed, long })) {
    version = shown;
    const versions = [{ id: ranked.id, shown: 0 }];
    await put(page, { 'bot-arena:unseen': JSON.stringify({ format: 1, versions }) });
    // The page follows its results as they're turned over. On a clock that stands still, it can't
    // scroll between the two steps of a check.
    await openStill(page, address);
    await expect(heading(page)).toContainText(shown.botName);
    await check(state);
    const showAll = page.getByRole('button', { name: 'Show all' });
    await expect(showAll).toHaveCount(shown.ranking.status === 'ranked' ? 1 : 0);
    if (shown.ranking.status !== 'ranked') continue;
    await showAll.click();
    await expect(showAll).toHaveCount(0);
    await check(`${state}, all turned over`);
  }
  for (const id of ['a', 'b', 'c']) {
    await openStill(page, `/workshop/submit?script=${id}`);
    await expect(page.getByText('Loading your account…')).toHaveCount(0);
    await check(`submitting ${id}`);
  }
  const unnamed = apiExamples.getMe.success.find(({ name }) => name === null);
  await page.route('**/api/me', (route) => route.fulfill({ json: unnamed }));
  await openStill(page, submitAddress);
  await expect(nameField(page)).toBeVisible();
  await page.getByRole('button', { name: 'Save name and submit' }).click();
  await check('without a name');
});

test('the results are where the design has them', async ({ page }) => {
  await pretend(page, { version: () => ranked });
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, address);
  // From 06-ranked-result.png, which is drawn at 935 of 1440 pixels.
  const place = async (locator: ReturnType<Page['locator']>, x: number, y: number) => {
    const box = await boxOf(locator);
    expect(Math.abs(box.x - (x * 1440) / 935), `x of ${x}, ${y}`).toBeLessThan(8);
    expect(Math.abs(box.y - (y * 1440) / 935), `y of ${x}, ${y}`).toBeLessThan(12);
  };
  await place(heading(page), 86, 73);
  await place(page.getByRole('link', { name: 'See the leaderboard' }), 86, 147);
  await place(improve(page), 260, 157);
  await place(page.getByRole('link', { name: 'Match 1 against kilovolt: Win' }), 325, 294);
  await place(page.getByRole('row').nth(5), 86, 474);
});

test('the button is there only when the script can run, and the address says why not', async ({
  page,
}) => {
  await store(page, {
    broken: textScript('Broken', 'mvoe\nshot'),
    empty: textScript('Empty', '# nothing'),
    loose: JSON.stringify({
      format: 2,
      name: 'Loose',
      content: {
        type: 'blocks',
        program: builtInPrograms.hunter,
        draft: {
          version: 1,
          pieces: [
            { x: 0, y: 0, body: [{ type: 'move' }] },
            { x: 300, y: 0, body: [{ type: 'shoot' }] },
          ],
        },
      },
    }),
  });
  for (const [id, reason] of [
    ['broken', 'Fix the 2 errors to submit this bot.'],
    ['empty', 'Type at least one command to submit this bot.'],
    ['loose', 'Fix the problems with the blocks to submit this bot.'],
  ] as const) {
    await open(page, `/workshop?script=${id}`);
    await expect(page.getByRole('button', { name: 'Run match', exact: true })).toBeDisabled();
    await expect(toSubmit(page)).toHaveCount(0);
    await open(page, `/workshop/submit?script=${id}`);
    await expect(page.getByRole('main').getByRole('listitem').first()).toHaveText(reason);
    await expect(page.getByText('No errors in the script')).toHaveCount(0);
    await expect(signInHere(page)).toHaveCount(0);
    await page.getByRole('link', { name: 'Go back and fix it' }).click();
    await expect(page).toHaveURL(`/workshop?script=${id}`);
  }
  // Blocks that can run lead there too.
  await open(page, '/workshop?bot=hunter&editor=blocks');
  await toSubmit(page).click();
  await expect(heading(page)).toHaveText('Submit Hunter to ranked play');
  await expect(page.getByText('14 of 500 nodes, 2 of 10 levels deep')).toBeVisible();
  await page.goBack();
  await expect(page.locator('.blocklyDraggable').first()).toBeVisible();
  await open(page, '/workshop/submit?script=nothing');
  await expect(heading(page)).toHaveText('Script not found');
  await open(page, '/workshop/submit');
  await expect(heading(page)).toHaveText('Submit to ranked play');
});

test('no button makes way for one that submits, under the same click', async ({ page }) => {
  let submitted = 0;
  const held = Promise.withResolvers<undefined>();
  await pretend(page);
  await page.route('**/api/versions', async (route) => {
    submitted += 1;
    await held.promise;
    await route.fulfill({ status: 403, json: { error: 'cross-site' } });
  });
  await store(page, { a: textScript('Mine', 'shoot') });
  // As wide as a tablet and low enough to scroll the button to just where the editor's was.
  await page.setViewportSize({ width: 820, height: 500 });
  await open(page, submitAddress);
  const target = await boxOf(toSubmit(page));
  await open(page, '/workshop?script=a');
  await toSubmit(page).scrollIntoViewIfNeeded();
  await page.evaluate(
    (top) => {
      scrollBy(0, top);
    },
    (await boxOf(toSubmit(page))).y - target.y,
  );
  const link = await boxOf(toSubmit(page));
  const [x, y] = [link.x + link.width / 2, link.y + link.height / 2];
  expect(x > target.x && x < target.right && y > target.y && y < target.bottom).toBe(true);

  // The second click of a double click, once the submit screen is there.
  await page.mouse.click(x, y);
  await expect(page.getByRole('heading', { name: 'Submit as nightshift' })).toBeVisible();
  await page.mouse.down({ clickCount: 2 });
  await page.mouse.up({ clickCount: 2 });
  // The server is held, so it would still say “Submitting…”.
  await expect(page.getByRole('button', { name: 'Submitting…' })).toHaveCount(0);
  // A click of its own always counts, even with the pointer left where it was.
  await page.mouse.click(x, y);
  await expect(page.getByRole('button', { name: 'Submitting…' })).toBeVisible();
  held.resolve(undefined);
  await expect(message(page)).toContainText('The server didn’t accept this script');
  expect(submitted).toBe(1);

  // From an account that couldn't be reached.
  await page.route('**/api/me', (route) => route.abort(), { times: 1 });
  await open(page, submitAddress);
  const again = page.getByRole('main').getByRole('button', { name: 'Try again' });
  await again.scrollIntoViewIfNeeded();
  const old = await boxOf(again);
  await page.mouse.click(old.x + 20, old.y + 20);
  await expect(page.getByRole('heading', { name: 'Submit as nightshift' })).toBeVisible();
  await expect(
    page
      .locator('[tabindex="-1"]')
      .filter({ has: toSubmit(page) })
      .last(),
  ).toBeFocused();
  const now = await boxOf(toSubmit(page));
  expect(now.y > old.bottom || now.bottom < old.y).toBe(true);
});

test('the first ordinary click on the submit screen submits, also where the editor’s button was', async ({
  page,
}) => {
  let submitted = 0;
  await pretend(page);
  await page.route('**/api/versions', async (route) => {
    submitted += 1;
    await route.fulfill({ status: 403, json: { error: 'cross-site' } });
  });
  await store(page, { a: textScript('Mine', 'shoot') });
  await page.setViewportSize({ width: 820, height: 500 });
  await open(page, submitAddress);
  const target = await boxOf(toSubmit(page));
  await open(page, '/workshop?script=a');
  await toSubmit(page).scrollIntoViewIfNeeded();
  await page.evaluate(
    (top) => {
      scrollBy(0, top);
    },
    (await boxOf(toSubmit(page))).y - target.y,
  );
  const link = await boxOf(toSubmit(page));
  const [x, y] = [link.x + link.width / 2, link.y + link.height / 2];
  expect(x > target.x && x < target.right && y > target.y && y < target.bottom).toBe(true);
  await page.mouse.click(x, y);
  await expect(page.getByRole('heading', { name: 'Submit as nightshift' })).toBeVisible();
  expect(submitted).toBe(0);
  await page.mouse.click(x, y);
  await expect(message(page)).toContainText('The server didn’t accept this script');
  expect(submitted).toBe(1);
});

test('without a server, signing in explains itself and the script stays', async ({ page }) => {
  await store(page, { a: textScript('Mine', 'shoot') });
  await open(page, submitAddress);
  await page.route('**/api/health', (route) => route.abort());
  await signInHere(page).click();
  await expect(message(page)).toContainText('The server can’t be reached, so you can’t sign in');
  await page.unroute('**/api/health');
  await page.route('**/api/health', (route) =>
    route.fulfill({ json: { status: 'ok', database: 'not-configured', signIn: 'configured' } }),
  );
  await signInHere(page).click();
  await expect(message(page)).toContainText('Signing in isn’t available on this site right now.');
  await expect(page).toHaveURL(submitAddress);
  await expect(heading(page)).toHaveText(/^Submit Mine/);
});

test('other refusals have their own words, and one click is one try', async ({ page }) => {
  await pretend(page);
  await store(page, { a: textScript('Mine', 'shoot') });
  await open(page, submitAddress);
  let tries = 0;
  for (const [reply, words] of [
    [
      { status: 429, json: { error: 'rate-limited' }, headers: { 'retry-after': '9' } },
      'Wait 9 seconds',
    ],
    [{ status: 403, json: { error: 'cross-site' } }, 'The server didn’t accept this script.'],
    [{ status: 500, json: { error: 'internal' } }, 'may have been submitted or not'],
  ] as const) {
    await page.route('**/api/versions', async (route) => {
      tries += 1;
      await route.fulfill(reply);
    });
    await toSubmit(page).dblclick();
    await expect(message(page)).toContainText(words);
    await page.unroute('**/api/versions');
  }
  expect(tries).toBe(3);
  await page.route('**/api/me', (route) => route.abort());
  await toSubmit(page).click();
  await expect(message(page)).toContainText('so nothing was submitted');
});
