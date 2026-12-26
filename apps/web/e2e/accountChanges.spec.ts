// What the tabs of a browser do when its sign-in ends or changes under them, with the real server.
import { expect, test, type Page, type Request, type Response, type Route } from '@playwright/test';
import {
  changeAccount,
  header,
  hearNothing,
  newName,
  showAgain,
  signIn,
  signInButton,
} from './accounts.ts';
import { put } from './challenges.ts';
import { hasDatabase, query } from './database.ts';
import { addEntrant, addSeries, builtIn } from './ladder.ts';
import { allThere, open, store } from './page.ts';
import { textScript } from './practicePage.ts';

test.skip(!hasDatabase, 'DATABASE_URL is not set');

const main = (page: Page) => page.getByRole('main');
const nameButton = (page: Page, name: string) => header(page).getByRole('button', { name });
const signOut = async (page: Page, name: string) => {
  await nameButton(page, name).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
};
const nameOf = async (id: string) =>
  (await query('select name from players where id = $1', [id])) as { name: string }[];

/** Ends a player's sessions on the server, which no browser hears about. */
const endSessions = (id: string) => query('delete from sessions where player_id = $1', [id]);

/**
 * Lets the server do what it's asked once, and holds its answer back. From here on, the page waits for
 * as long as that takes. It would give up after 15 seconds, and other tabs can need longer than that.
 */
async function holdAnswer(page: Page, path: string) {
  const waitForever = () => {
    AbortSignal.timeout = () => new AbortController().signal;
  };
  await page.addInitScript(waitForever);
  await page.evaluate(waitForever);
  const asked = Promise.withResolvers<number>();
  const held = Promise.withResolvers<undefined>();
  await page.route(
    path,
    async (route) => {
      const response = await route.fetch();
      asked.resolve(response.status());
      await held.promise;
      await route.fulfill({ response });
    },
    { times: 1 },
  );
  return {
    /** Its status, once the server has answered. */
    asked: asked.promise,
    release: async () => {
      const arrived = page.waitForResponse(path);
      held.resolve(undefined);
      await arrived;
    },
  };
}

/**
 * Stops the page's clock, a minute from now. Whatever the page asked for has to be there before, such
 * as the list on it: the jump is longer than the page waits for an answer, so it would give up.
 */
async function stopClock(page: Page) {
  await allThere(page);
  await page.clock.pauseAt(Date.now() + 60_000);
}

/** The status of an answer, once all of it is there and the clock can go on. */
async function statusOf(answer: Response | null | undefined) {
  await answer?.finished();
  return answer?.status();
}

/**
 * Moves the page's clock, which has to stand still, until the page asks who is signed in. Returns the
 * status of the answer. No time passes until that is there, or the page would give up on it. A
 * moment between the steps lets the page read the answer before, and the request be heard of here.
 */
async function letItAsk(page: Page) {
  const asked: Request[] = [];
  const listen = (request: Request) => {
    if (request.url().endsWith('/api/me')) asked.push(request);
  };
  page.on('request', listen);
  await expect(async () => {
    if (asked.length === 0) await page.clock.runFor(1_000);
    expect(asked).not.toEqual([]);
  }).toPass({ intervals: [50] });
  page.off('request', listen);
  return statusOf(await asked[0]?.response());
}

for (const isTold of [true, false])
  test(`a name for one player is never given to the next, ${isTold ? 'which the tab is told' : 'which nothing tells the tab'}`, async ({
    page,
  }) => {
    const [first, second] = [await addEntrant(), await addEntrant()];
    if (!isTold) await hearNothing(page);
    await open(page, '/replays');
    await signIn(page, first.account);
    const dialog = page.getByRole('dialog');
    const rename = async (from: string, to: string) => {
      await nameButton(page, from).click();
      await page.getByRole('button', { name: 'Change display name' }).click();
      await page.getByRole('textbox', { name: 'Display name' }).fill(to);
      await page.getByRole('button', { name: 'Save name' }).click();
    };
    // The ordinary case.
    const third = newName();
    await rename(first.name, third);
    await expect(dialog).toBeHidden();
    await expect(nameButton(page, third)).toBeVisible();

    // The dialog was open the whole time.
    await nameButton(page, third).click();
    await page.getByRole('button', { name: 'Change display name' }).click();
    await page.getByRole('textbox', { name: 'Display name' }).fill(newName());
    await changeAccount(page, second.account);
    const sent: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'PUT') sent.push(request.url());
    });
    await page.getByRole('button', { name: 'Save name' }).click();
    await expect(dialog.getByRole('alert')).toContainText('Who is signed in to this browser has');
    await expect(nameButton(page, second.name)).toBeAttached();
    expect(sent).toEqual([]);
    await page.keyboard.press('Escape');

    // And now the answer is late.
    const answer = await holdAnswer(page, '**/api/me/name');
    const fourth = newName();
    await rename(second.name, fourth);
    expect(await answer.asked).toBe(200);
    await changeAccount(page, first.account);
    await answer.release();
    await expect(dialog.getByRole('alert')).toContainText('Who is signed in to this browser has');
    await page.keyboard.press('Escape');
    await expect(nameButton(page, third)).toBeVisible();
    await expect(header(page)).not.toContainText(fourth);
    expect(await nameOf(first.id)).toEqual([{ name: third }]);
    expect(await nameOf(second.id)).toEqual([{ name: fourth }]);
  });

test('a message that signing out failed goes once it isn’t true', async ({ page, context }) => {
  const player = await addEntrant();
  await open(page, '/replays');
  await signIn(page, player.account);
  const message = page.getByRole('alert').filter({ hasText: 'still' });
  const fail = async (how: 'lost' | 'refused') => {
    await page.route(
      '**/api/auth/sign-out',
      (route) => (how === 'lost' ? route.abort() : route.fulfill({ status: 403 })),
      { times: 1 },
    );
    await signOut(page, player.name);
    await expect(message).toContainText(
      how === 'lost' ? 'you may still be signed in' : 'you’re still signed in',
    );
    await expect(nameButton(page, player.name)).toBeVisible();
  };
  await fail('refused');
  // It works in another tab.
  const other = await context.newPage();
  await open(other, '/leaderboard');
  await signOut(other, player.name);
  await expect(signInButton(page)).toBeVisible();
  await expect(message).toHaveCount(0);
  // It isn't true of whoever comes next either, or of the same player's next sign-in.
  await signIn(other, player.account);
  await expect(nameButton(page, player.name)).toBeVisible();
  await expect(message).toHaveCount(0);
  await fail('lost');
  await changeAccount(other, (await addEntrant()).account);
  await expect(nameButton(page, player.name)).toHaveCount(0);
  await expect(message).toHaveCount(0);
});

test('signing out that worked, though its answer got lost, is noticed', async ({ page }) => {
  const player = await addEntrant();
  await open(page, '/replays');
  await signIn(page, player.account);
  await page.route('**/api/auth/sign-out', async (route) => {
    await route.fetch();
    await route.abort();
  });
  await signOut(page, player.name);
  await expect(signInButton(page)).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(main(page)).toContainText('You’re signed out.');
});

test('while it isn’t known whether signing out worked, the page says so and asks until it is', async ({
  page,
}) => {
  const player = await addEntrant();
  await page.setViewportSize({ width: 360, height: 740 });
  await page.clock.install();
  await open(page, '/leaderboard');
  await signIn(page, player.account);
  // The server does it, but its answer gets lost, and then it's away.
  await page.route('**/api/auth/sign-out', async (route) => {
    await route.fetch();
    await route.abort();
  });
  const down = (route: Route) => route.fulfill({ status: 500, json: { error: 'internal' } });
  await page.route('**/api/me', down);
  // From here on, only `runFor` lets time pass, so the page asks nothing by itself before that.
  await stopClock(page);
  let answered = page.waitForResponse('**/api/me');
  await signOut(page, player.name);
  const message = page.getByRole('alert');
  await expect(message).toContainText('you may still be signed in');
  await expect(message).not.toContainText('you’re still signed in');
  // The menu would cover it here.
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeHidden();
  await expect(nameButton(page, player.name)).toBeFocused();
  expect(await statusOf(await answered)).toBe(500);

  answered = page.waitForResponse('**/api/me');
  await page.getByRole('link', { name: 'Replays' }).click();
  expect(await statusOf(await answered)).toBe(500);
  await expect(message).toContainText('you may still be signed in');
  await expect(nameButton(page, player.name)).toBeVisible();

  // Nobody touches the page any more. Its list is asked for only now, and has the time it needs: the
  // page asks who it is at most 8 seconds from here, and gives up on an answer after 15.
  await page.unroute('**/api/me', down);
  expect(await letItAsk(page)).toBe(401);
  await expect(signInButton(page)).toBeVisible();
  await expect(message).toHaveCount(0);
  await expect(header(page)).not.toContainText(player.name);
});

test('“signed in” doesn’t mean that signing out can’t still happen', async ({ page }) => {
  const player = await addEntrant();
  await page.clock.install();
  await open(page, '/workshop');
  await signIn(page, player.account);
  // The database is slow, so the API gives up before that is done.
  await page.route('**/api/auth/sign-out', (route) =>
    route.fulfill({ status: 500, json: { error: 'internal' } }),
  );
  await stopClock(page);
  const answered = page.waitForResponse('**/api/me');
  await signOut(page, player.name);
  const message = page.getByRole('alert');
  await expect(message).toContainText('you may still be signed in');
  await message.evaluate((element) => {
    element.setAttribute('data-first', '');
  });

  expect(await statusOf(await answered)).toBe(200);
  expect(await letItAsk(page)).toBe(200);
  // Trying again is always possible. This time it's refused.
  await page.route('**/api/auth/sign-out', (route) => route.fulfill({ status: 403 }));
  await signOut(page, player.name);
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeHidden();
  await expect(nameButton(page, player.name)).toBeFocused();
  expect(await letItAsk(page)).toBe(200);
  // Still the same element, so a screen reader has read it out only once.
  await expect(message).toContainText('you may still be signed in');
  await expect(message).toHaveAttribute('data-first');

  // Now the database gets to it.
  await endSessions(player.id);
  expect(await letItAsk(page)).toBe(401);
  await expect(signInButton(page)).toBeVisible();
  await expect(message).toHaveCount(0);
});

for (const isTold of [true, false])
  for (const late of ['signing out', 'who it is'] as const)
    test(`a late answer about ${late} leaves a newer sign-in alone, ${isTold ? 'which the tab is told' : 'which nothing tells the tab'}`, async ({
      page,
      context,
    }) => {
      const [first, second] = [await addEntrant(), await addEntrant()];
      if (!isTold) await hearNothing(page);
      await open(page, '/replays');
      await signIn(page, first.account);
      const other = await context.newPage();
      const answer = await holdAnswer(
        page,
        late === 'signing out' ? '**/api/auth/sign-out' : '**/api/me',
      );
      if (late === 'signing out') {
        await signOut(page, first.name);
        expect(await answer.asked).toBe(204);
      } else {
        await endSessions(first.id);
        await page.reload();
        expect(await answer.asked).toBe(401);
      }
      await open(other, '/leaderboard');
      await signIn(other, second.account);
      const cookies = await context.cookies();
      expect(cookies.map(({ name }) => name).toSorted()).toEqual([
        'bot-arena-session',
        'bot-arena-signed-in',
      ]);

      await answer.release();
      await expect(nameButton(page, second.name)).toBeVisible();
      await expect(page.locator('body')).not.toContainText(first.name);
      await open(other, '/replays');
      await expect(nameButton(other, second.name)).toBeVisible();
      expect(await context.cookies()).toEqual(cookies);
    });

test('“Submit it again” goes with the sign-in that it was for', async ({ page, context }) => {
  const player = await addEntrant();
  await store(page, { a: textScript('Mine', 'shoot') });
  await page.goto('/workshop/submit?script=a');
  await signIn(page, player.account);
  const submit = page.getByRole('button', { name: 'Submit to ranked play' });
  const again = page.getByRole('button', { name: 'Submit it again' });
  await submit.click();
  await expect(page).toHaveURL(/\/ranked\//);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/climbed|dropped|stayed/, {
    timeout: 60_000,
  });
  await page.goBack();
  await submit.click();
  await expect(again).toBeVisible();

  // The same player signs out and in again in another tab.
  const other = await context.newPage();
  await open(other, '/leaderboard');
  await signOut(other, player.name);
  await expect(again).toHaveCount(0);
  await signIn(other, player.account);
  await expect(page.getByRole('heading', { name: `Submit as ${player.name}` })).toBeVisible();
  await expect(again).toHaveCount(0);
  // The way there is open again, and leads somewhere.
  await submit.click();
  await again.click();
  await expect(page).toHaveURL(/\/ranked\//);
  const count = 'select count(*)::int as count from versions where player_id = $1';
  // Two that were submitted here, and the one that the player began with.
  expect(await query(count, [player.id])).toEqual([{ count: 3 }]);
});

test('a session that ended before a page opened is said there, with the way back in', async ({
  page,
}) => {
  const player = await addEntrant();
  const [match = ''] = await addSeries(player, await builtIn('sentry'));
  await page.goto(`/replays/ranked/${match}`);
  await signIn(page, player.account);
  const yours = page.getByRole('region', { name: 'Your script this turn' });
  await expect(yours).toBeVisible();

  await endSessions(player.id);
  let asked = 0;
  page.on('request', (request) => (asked += Number(request.url().endsWith('/api/me'))));
  await page.reload();
  const notice = main(page).getByRole('alert');
  await expect(notice).toContainText('You’re signed out.');
  await expect(yours).toHaveCount(0);
  await expect(signInButton(page)).toBeVisible();
  // The cookie that is left makes no more requests.
  await showAgain(page);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(notice).toBeVisible();
  expect(asked).toBe(1);

  await notice.getByRole('link', { name: 'Sign in again' }).click();
  await page.getByLabel('Account').fill(player.account);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(`/replays/ranked/${match}`);
  await expect(yours).toBeVisible();
  await expect(notice).toHaveCount(0);
});

test('Replays says that the session ended, also with results that aren’t turned over', async ({
  page,
}) => {
  const player = await addEntrant();
  await addSeries(player, await builtIn('sentry'));
  await put(page, {
    'bot-arena:unseen': JSON.stringify({
      format: 1,
      versions: [{ id: player.versionId, shown: 0 }],
    }),
  });
  await page.goto('/replays');
  await signIn(page, player.account);
  await expect(
    main(page)
      .getByRole('link', { name: /^Turn over/ })
      .first(),
  ).toBeVisible();

  await endSessions(player.id);
  // The link to the page that is open loads the list again.
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Replays' })
    .click();
  await expect(main(page)).toContainText('You’re signed out. Sign in again to see your ranked');
  await expect(main(page)).not.toContainText('Something went wrong');
  await expect(main(page).getByRole('link', { name: 'Sign in with Google' })).toBeVisible();
  await expect(signInButton(page)).toBeVisible();
});
