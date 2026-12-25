// Signing in, with the fake Google of `apps/api/dev`. The security cases are in `apps/api/test`.
import { randomUUID } from 'node:crypto';
import { expect, test, type Page, type Route } from '@playwright/test';
import { apiExamples } from '../../../packages/contracts/fixtures/index.ts';
import {
  answer,
  chooseName,
  header,
  newName,
  pretend,
  showAgain,
  signIn,
  signInButton,
} from './accounts.ts';
import { hasDatabase, query } from './database.ts';
import { boxOf, layoutProblems, open, stored, textSmallerThan } from './page.ts';

test.describe('with a database', () => {
  test.skip(!hasDatabase, 'DATABASE_URL is not set');

  test('a new player signs in, chooses a name, reloads and signs out, by keyboard alone', async ({
    page,
  }) => {
    const { keyboard } = page;
    const name = newName();
    await open(page, '/replays');
    await signInButton(page).focus();
    await keyboard.press('Enter');
    await page.getByLabel('Account').fill(randomUUID());
    await keyboard.press('Enter');

    await expect(page).toHaveURL('/replays');
    const spoken = header(page).getByRole('status').first();
    await expect(spoken).toHaveText('You’re signed in.');
    const choose = header(page).getByRole('button', { name: 'Choose a name' });
    await choose.focus();
    await keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: 'Choose a display name' })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Display name' })).toBeFocused();
    await keyboard.press('Escape');
    await expect(choose).toBeFocused();
    // Closed for the browser is a moment before closed for the page.
    await expect(page.locator('dialog')).toHaveCount(0);
    await keyboard.press('Enter');
    await expect(page.getByRole('textbox', { name: 'Display name' })).toBeFocused();
    await keyboard.type(name);
    await keyboard.press('Enter');

    const menu = header(page).getByRole('button', { name });
    await expect(menu).toBeFocused();
    await expect(spoken).toHaveText(`Signed in as ${name}.`);
    await page.reload();
    await expect(menu).toBeVisible();

    await menu.focus();
    await keyboard.press('Enter');
    await keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Change display name' })).toBeFocused();
    await keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeHidden();
    await expect(menu).toBeFocused();
    await keyboard.press('Enter');
    await keyboard.press('Tab');
    await keyboard.press('Tab');
    await keyboard.press('Enter');
    await expect(signInButton(page)).toBeFocused();
    await expect(spoken).toHaveText('You’re signed out.');
    await page.reload();
    await expect(signInButton(page)).toBeVisible();
    // What is left is a token that the server has forgotten, which no page can read.
    const left = await page.context().cookies();
    expect(left.map(({ name, httpOnly }) => [name, httpOnly])).toEqual([
      ['bot-arena-session', true],
    ]);
    expect((await page.request.get('/api/me')).status()).toBe(401);
  });

  test('a name that can’t be used says why, and the player can go on', async ({ page }) => {
    const taken = newName();
    await query('insert into players (google_subject, name) values ($1, $1)', [taken]);
    await open(page, '/');
    await signIn(page);
    await header(page).getByRole('button', { name: 'Choose a name' }).click();
    const field = page.getByRole('textbox', { name: 'Display name' });
    const save = page.getByRole('button', { name: 'Save name' });

    for (const [typed, reason] of [
      ['', 'Type a name.'],
      ['ab', 'This is too short.'],
      ['a'.repeat(21), 'This is too long.'],
      ['12345', 'Use at least one letter.'],
      ['two words', 'Use only the letters A to Z'],
      ['été', 'Use only the letters A to Z'],
      ['hUNTER', '“hUNTER” belongs to a built-in bot.'],
      [taken.toUpperCase(), `“${taken.toUpperCase()}” is already taken.`],
    ] as const) {
      await field.fill(typed);
      await save.click();
      await expect(page.getByRole('dialog').getByRole('alert')).toContainText(reason);
      await expect(field).toHaveAccessibleDescription(new RegExp(reason));
      await expect(field).toHaveAttribute('aria-invalid', 'true');
      await expect(field).toBeFocused();
      await expect(field).toHaveValue(typed);
    }
    const name = newName();
    await field.fill(`  ${name} `);
    await save.click();
    await expect(page.getByRole('dialog')).toBeHidden();

    // And changes it later.
    await header(page).getByRole('button', { name }).click();
    await page.getByRole('button', { name: 'Change display name' }).click();
    await expect(field).toHaveValue(name);
    await field.fill(`${name}-2`);
    await save.click();
    await expect(header(page).getByRole('button', { name: `${name}-2` })).toBeVisible();
  });

  for (const [editor, edit, shows] of [
    [
      'text',
      async (page: Page) => {
        await page.locator('.cm-content').click();
        await page.keyboard.press('ControlOrMeta+a');
        await page.keyboard.type('shoot // mine');
      },
      (page: Page) => expect(page.locator('.cm-content')).toHaveText('shoot // mine'),
    ],
    [
      'blocks',
      async (page: Page) => {
        await page.locator('.blocklyDraggable', { hasText: 'shoot' }).last().click();
        await page.keyboard.press('Delete');
      },
      (page: Page) => expect(page.locator('main pre')).not.toContainText('shoot'),
    ],
  ] as const) {
    test(`an edited ${editor} script is there after signing in`, async ({ page }) => {
      await open(page, `/workshop?bot=hunter&editor=${editor}`);
      await edit(page);
      await shows(page);
      const count = Object.keys(await stored(page)).length;
      // At once, before anything that waits could be saved.
      await signIn(page);

      await expect(page).toHaveURL(/^[^?]+\/workshop\?script=\w+$/);
      await shows(page);
      expect(Object.keys(await stored(page))).toHaveLength(count);
    });
  }

  test('work that can’t be saved stays in its tab while the player signs in in another', async ({
    page,
    context,
  }) => {
    await page.addInitScript(() => {
      Storage.prototype.setItem = () => {
        throw new DOMException('Full', 'QuotaExceededError');
      };
    });
    await open(page, '/workshop?bot=hunter&editor=text');
    await expect(page.getByText('Text script, not saved').first()).toBeVisible();
    await page.locator('.cm-content').click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('shoot');

    const opened = context.waitForEvent('page');
    await signInButton(page).click();
    await expect(header(page).getByText('Opened in a new tab')).toBeVisible();
    const other = await opened;
    await answer(other, randomUUID());
    await expect(header(other).getByRole('button', { name: 'Choose a name' })).toBeVisible();

    await showAgain(page);
    await expect(header(page).getByRole('button', { name: 'Choose a name' })).toBeVisible();
    await expect(page.locator('.cm-content')).toHaveText('shoot');
  });

  test('after cancelling, there is a message and a way to retry', async ({ page }) => {
    await open(page, '/workshop?bot=sentry&editor=blocks');
    await signInButton(page).click();
    await answer(page, 'nobody', 'cancelled');

    const message = page.getByRole('alert');
    await expect(message).toContainText('You cancelled signing in');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sentry');
    expect(page.url()).not.toContain('signInError');
    await message.getByRole('link', { name: 'Try again' }).click();
    await answer(page, 'nobody', 'refused-code');
    await expect(message).toContainText('Signing in didn’t work');

    // It's about that one time.
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sentry');
    await expect(message).toBeHidden();
    await signInButton(page).click();
    await answer(page, 'nobody', 'cancelled');
    await message.getByRole('button', { name: 'Close' }).click();
    await expect(message).toBeHidden();
    await expect(page.getByRole('main')).toBeFocused();
    await signIn(page);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sentry');
    await expect(message).toBeHidden();
  });

  test('two tabs can sign in at once, and one can sign the other out', async ({
    page,
    context,
  }) => {
    const other = await context.newPage();
    // As in a browser that can't tell a page about a change of its cookies. One that can is in
    // `ranked.spec.ts`.
    await other.addInitScript(() => {
      Object.defineProperty(window, 'cookieStore', { value: undefined });
    });
    const account = randomUUID();
    await open(page, '/replays');
    await open(other, '/leaderboard');
    await signInButton(page).click();
    await signInButton(other).click();
    const answered = page.waitForRequest(/\/api\/auth\/callback\//);
    await answer(page, account);
    await answer(other, account);
    await expect(page).toHaveURL('/replays');
    await expect(other).toHaveURL('/leaderboard');
    for (const tab of [page, other]) {
      await expect(header(tab).getByRole('button', { name: 'Choose a name' })).toBeVisible();
    }

    // Google's answer again, as with Back or a reload. The player is still signed in.
    await other.goto((await answered).url());
    await expect(other).toHaveURL('/');
    await expect(header(other).getByRole('button', { name: 'Choose a name' })).toBeVisible();
    await expect(other.getByRole('alert')).toBeHidden();

    await header(page).getByRole('button', { name: 'Sign out' }).click();
    await expect(signInButton(page)).toBeVisible();
    // This one hasn't noticed yet.
    await chooseName(other, newName());
    const problem = other.getByRole('dialog').getByRole('alert');
    await expect(problem).toContainText('You’re no longer signed in');
    await expect(problem.getByRole('link', { name: 'Sign in' })).toBeVisible();
    await other.keyboard.press('Escape');
    await expect(signInButton(other)).toBeVisible();
    await signIn(page, account);
    await showAgain(other);
    await expect(header(other).getByRole('button', { name: 'Choose a name' })).toBeVisible();
    await header(page).getByRole('button', { name: 'Sign out' }).click();
    await expect(signInButton(page)).toBeVisible();
    await showAgain(other);
    await expect(signInButton(other)).toBeVisible();
  });

  test('an API that is slow, down or answers with nonsense is no dead end', async ({ page }) => {
    await open(page, '/');
    await signIn(page);
    const again = header(page).getByRole('button', { name: 'Try again' });

    for (const body of ['<html>', '{}', '{"id":1}']) {
      await page.route('/api/me', (route) => route.fulfill({ body }));
      await page.reload();
      await expect(header(page).getByText('Your account can’t be reached')).toBeVisible();
      await page.unroute('/api/me');
    }
    let goOn = () => {};
    const waiting = new Promise<void>((resolve) => (goOn = resolve));
    await page.route('/api/me', async (route) => {
      await waiting;
      await route.continue();
    });
    await again.click();
    await expect(header(page).getByText('Loading your account…')).toBeVisible();
    await page.getByRole('link', { name: 'Build with blocks' }).click();
    await expect(page.getByRole('button', { name: 'Run match', exact: true })).toBeVisible();
    goOn();
    await expect(header(page).getByRole('button', { name: 'Choose a name' })).toBeVisible();

    const down = /\/api\/(me\/name|auth\/sign-out)$/;
    await page.route(down, (route) => route.abort());
    await chooseName(page, newName());
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('alert')).toContainText('The name couldn’t be saved.');
    await page.unroute(down);
    await dialog.getByRole('button', { name: 'Save name' }).click();
    await expect(dialog).toBeHidden();

    await page.route(down, (route) => route.fulfill({ status: 500, body: '{"error":"internal"}' }));
    const signOut = async () => {
      await header(page).getByRole('button').click();
      await page.getByRole('button', { name: 'Sign out' }).click();
    };
    await signOut();
    await expect(page.getByRole('alert')).toContainText('you may still be signed in');
    await page.unroute(down);
    await signOut();
    await expect(signInButton(page)).toBeVisible();
    await expect(page.getByRole('alert')).toBeHidden();
  });

  test('signing in works on localhost too, which has cookies of its own', async ({
    page,
    baseURL,
  }) => {
    await page.goto(`${baseURL?.replace('127.0.0.1', 'localhost') ?? ''}/replays`);
    await signIn(page);
    expect(new URL(page.url()).hostname).toBe('localhost');
    await expect(header(page).getByRole('button', { name: 'Choose a name' })).toBeVisible();
  });

  test('the header fits, whatever is in it', async ({ page }) => {
    const widths = [1440, 1280, 1024, 900, 860, 820, 800, 799, 700, 600, 480, 430, 390, 360, 320];
    await open(page, '/replays');
    const check = async (state: string) => {
      // The account's text can be the first in its font.
      await page.evaluate(() => document.fonts.ready);
      for (const width of widths) {
        await page.setViewportSize({ width, height: 800 });
        const { right } = await boxOf(header(page));
        expect(right, state).toBe(width);
        expect(await layoutProblems(page), `${state} at ${width}`).toEqual([]);
        for (const control of await header(page).locator('a, button').all()) {
          if (!(await control.isVisible())) continue;
          const box = await boxOf(control);
          expect(box.x, state).toBeGreaterThanOrEqual(0);
          expect(box.right, `${state} at ${width}`).toBeLessThanOrEqual(width);
        }
      }
      expect(await textSmallerThan(page, 15)).toEqual([]);
    };
    await check('signed out');
    await signIn(page);
    await check('without a name');
    await chooseName(page, `${newName()}WWWWWWW`);
    await expect(page.getByRole('dialog')).toBeHidden();
    await check('with a long name');
  });
});

test.describe('with a name of', () => {
  for (const name of ['abc', 'W'.repeat(20)])
    test(`${name.length} letters, no page scrolls sideways, and the menu is below the name`, async ({
      page,
    }) => {
      const [example] = apiExamples.getMe.success;
      if (!example) throw new Error('There is no example');
      await pretend(page, { me: { ...example, name, activeVersion: null } });
      // The home page's bots and picture need more room than a phone has, until #134.
      const button = header(page).getByRole('button', { name, exact: true });
      for (const path of ['/replays', '/leaderboard', '/workshop?bot=hunter&editor=text']) {
        await page.setViewportSize({ width: 1440, height: 800 });
        await open(page, path);
        // The name can come after the rest, and be the first text in its font.
        await button.waitFor();
        await page.evaluate(() => document.fonts.ready);
        const entry = page.getByRole('button', { name: 'Change display name' });
        const expectBelow = async (state: string) => {
          // A window's new size is laid out at once, but the page hears of it with the next frame,
          // which is also the first one that a player sees.
          await page.evaluate(() => new Promise(requestAnimationFrame));
          const [above, box] = [await boxOf(button), await boxOf(page.locator('[popover]'))];
          expect(box.y, state).toBeGreaterThanOrEqual(above.bottom);
          // Close enough to belong to it.
          expect(box.y, state).toBeLessThan(above.bottom + 12);
          expect(box.x, state).toBeGreaterThanOrEqual(0);
          expect(box.right, state).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
        };
        await button.click();
        for (const width of [1440, 1280, 1024, 860, 820, 800, 799, 600, 390, 360, 320]) {
          const state = `${path} at ${width}`;
          // It's open while the window changes, and then it's opened there.
          await page.setViewportSize({ width, height: 800 });
          await expectBelow(state);
          const [scroll, room] = await page.evaluate(() => {
            const { scrollWidth, clientWidth } = document.documentElement;
            return [scrollWidth, clientWidth] as const;
          });
          expect(scroll, state).toBe(room);
          await page.keyboard.press('Escape');
          await expect(entry).toBeHidden();
          await button.click();
          await expectBelow(state);
        }
      }
      // Also after scrolling, when the name is higher up.
      await page.evaluate(() => {
        window.scrollTo(0, 20);
      });
      await page.keyboard.press('Escape');
      await button.click();
      const [above, box] = [await boxOf(button), await boxOf(page.locator('[popover]'))];
      expect(box.y).toBeGreaterThanOrEqual(above.bottom);
    });
});

test('trying again keeps the focus, and a screen reader hears that the account can’t be reached', async ({
  page,
}) => {
  await pretend(page);
  const [me] = apiExamples.getMe.success;
  let answer: Parameters<Route['fulfill']>[0] | null = null;
  let goOn = Promise.withResolvers<undefined>();
  let asked = 0;
  await page.route('**/api/me', async (route) => {
    asked += 1;
    await goOn.promise;
    await (answer ? route.fulfill(answer) : route.abort());
  });
  await page.goto('/leaderboard');
  const spoken = header(page).getByRole('status').first();
  await expect(spoken).toHaveText('Loading your account…');
  // The same element from the start: a screen reader hears nothing of one that comes with its text.
  const region = await spoken.evaluateHandle((element) => element);
  goOn.resolve(undefined);
  await expect(spoken).toHaveText('Your account can’t be reached');
  const again = header(page).getByRole('button', { name: 'Try again' });

  await again.focus();
  for (let press = 2; press < 5; press += 1) {
    goOn = Promise.withResolvers();
    await page.keyboard.press('Enter');
    await expect(spoken).toHaveText('Loading your account…');
    await expect(again).toBeFocused();
    // Again while it's asking.
    await page.keyboard.press('Enter');
    goOn.resolve(undefined);
    await expect(spoken).toHaveText('Your account can’t be reached');
    await expect(again).toBeFocused();
    expect(asked).toBe(press);
  }

  // The button goes, and the focus isn't lost with it.
  answer = { status: 429, headers: { 'retry-after': '2' }, json: { error: 'rate-limited' } };
  const limited = page.waitForResponse('**/api/me');
  await page.keyboard.press('Enter');
  await limited;
  // The page asks again by itself, and what it says stays until there is an answer.
  goOn = Promise.withResolvers();
  await expect(spoken).toHaveText('Your account comes in a moment');
  await expect(again).toHaveCount(0);
  expect(await page.evaluate(() => document.activeElement?.closest('header') !== null)).toBe(true);
  answer = null;
  goOn.resolve(undefined);
  await expect(again).toBeVisible();
  await again.focus();
  answer = { json: me };
  await page.keyboard.press('Enter');
  await expect(header(page).getByRole('button', { name: me?.name ?? '' })).toBeFocused();
  expect(await region.evaluate((element) => element.isConnected)).toBe(true);
  await expect(spoken).toHaveText(`Signed in as ${me?.name}.`);
});

test('the message after a failed sign-in doesn’t wait for the server', async ({ page }) => {
  const held = Promise.withResolvers<undefined>();
  let health: object = { database: 'unreachable', signIn: 'configured' };
  await page.route('**/api/health', async (route) => {
    await held.promise;
    await route.fulfill({ status: 503, json: health });
  });
  const message = page.getByRole('alert');
  await page.goto('/leaderboard?signInError=failed');
  await expect(message).toContainText('Signing in didn’t work, so you’re not signed in.');
  await expect(message.getByRole('link', { name: 'Try again' })).toBeVisible();
  const answered = page.waitForResponse('**/api/health');
  held.resolve(undefined);
  await answered;
  await expect(message).toContainText('Signing in didn’t work');
  await expect(message.getByRole('link', { name: 'Try again' })).toBeVisible();

  // Where nobody can sign in, it says so as soon as the server does.
  health = { database: 'not-configured', signIn: 'not-configured' };
  await page.goto('/leaderboard?signInError=failed');
  await expect(message).toContainText('Signing in isn’t available on this site right now.');
  await expect(message.getByRole('link')).toHaveCount(0);
});

test('a visitor makes no request to the API, and practice needs none', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => requests.push(new URL(request.url()).pathname));
  await open(page, '/workshop?bot=hunter&editor=text');
  await showAgain(page);
  await page.getByRole('button', { name: 'Run match', exact: true }).click();
  await expect(page).toHaveURL(/\/replays\/practice\//);
  await expect(signInButton(page)).toBeVisible();
  expect(requests.filter((path) => path.startsWith('/api'))).toEqual([]);
});

test('a link with a made-up error says nothing', async ({ page }) => {
  for (const value of ['', 'evil', '%3Cb%3Eevil', 'failed%20']) {
    await page.goto(`/workshop?signInError=${value}&x=1`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Workshop');
    await expect(page).toHaveURL('/workshop?x=1');
    await expect(page.getByRole('alert')).toBeHidden();
  }
});
