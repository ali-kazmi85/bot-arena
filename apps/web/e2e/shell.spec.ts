import { expect, test } from '@playwright/test';
import { boxOf, colorsAt, layoutProblems, open, screens, textSmallerThan } from './page.ts';

for (const path of screens) {
  test.describe(path, () => {
    for (const width of [1350, 1024]) {
      test(`nothing overlaps at ${width} px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 768 });
        await open(page, path);
        // The text editor puts its line numbers in place a frame after it appears.
        await expect.poll(() => layoutProblems(page)).toEqual([]);
      });
    }

    test('no text is smaller than 15 px', async ({ page }) => {
      await open(page, path);
      expect(await textSmallerThan(page, 15)).toEqual([]);
    });

    test('only the main button has the cut corner', async ({ page }) => {
      await page.setViewportSize({ width: 1350, height: 844 });
      await open(page, path);
      // Where letters and underlines fall differs between systems, and some reach a link's corners.
      // Without them, only the shapes of the controls are left.
      await page.addStyleTag({
        content: '* { color: transparent !important; text-decoration: none !important }',
      });
      const cut: string[] = [];
      for (const control of await page.locator('a, button, label').all()) {
        const { x, y, right, bottom } = await boxOf(control);
        const corners = await colorsAt(page, [
          [x + 2, y + 2],
          [right - 3, y + 2],
          [x + 2, bottom - 3],
          [right - 3, bottom - 3],
        ]);
        // One corner unlike the other three. The current page's line in the header changes two.
        const odd = corners.filter((color) => corners.filter((c) => c === color).length === 1);
        if (odd.length > 0) cut.push(await control.innerText());
      }
      expect(cut).toEqual([
        path.includes('bot=hunter&editor=')
          ? 'Run match'
          : expect.stringMatching(
              /^(Build with blocks|Choose a bot|Go to the home page|See the leaderboard|See your scripts|Sign in with Google)$/,
            ),
      ]);
    });

    test('nothing comes from another site', async ({ page, baseURL }) => {
      const requests: string[] = [];
      page.on('request', (request) => requests.push(request.url()));
      await open(page, path);
      await page.waitForLoadState('networkidle');

      const origins = new Set(requests.map((url) => new URL(url).origin));
      expect([...origins]).toEqual([baseURL]);
      // Fonts and scripts were among what was checked.
      expect(requests.filter((url) => url.endsWith('.woff2'))).not.toEqual([]);
      expect(requests.filter((url) => url.endsWith('.js'))).not.toEqual([]);
    });
  });
}

test('the header leads to each screen and marks the current one', async ({ page }) => {
  await open(page, '/');
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav.locator('[aria-current]')).toHaveCount(0);
  for (const name of ['Workshop', 'Replays', 'Leaderboard']) {
    await nav.getByRole('link', { name }).click();
    await expect(page).toHaveURL(`/${name.toLowerCase()}`);
    await expect(page).toHaveTitle(`${name} · Bot Arena`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
    await expect(nav.locator('[aria-current="page"]')).toHaveText(name);
    // So that a screen reader reads on from the new screen, not from the top.
    await expect(page.getByRole('main')).toBeFocused();
  }
  await page.getByRole('link', { name: 'Bot Arena' }).click();
  await expect(page).toHaveURL('/');
  await expect(page).toHaveTitle('Bot Arena');
});

test('a change of screen inside the workshop moves the focus too', async ({ page }) => {
  await open(page, '/workshop?bot=hunter&editor=blocks');
  await page.getByRole('navigation').getByRole('link', { name: 'Workshop' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Workshop');
  await expect(page.getByRole('main')).toBeFocused();

  for (const [name, script] of [
    ['Build with blocks', 'Block script, saved in this browser'],
    ['Write it as text', 'Text script, saved in this browser'],
  ] as const) {
    await open(page, '/workshop?bot=sentry&editor=voice');
    await page.getByRole('link', { name }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText(script)).toBeVisible();
    await expect(page.getByRole('main')).toBeFocused();
    // The next Enter must not follow a link the player hasn't reached.
    await page.keyboard.press('Enter');
    await expect(page.getByText(script)).toBeVisible();
  }
});

test('an unknown address says so and leads home', async ({ page }) => {
  for (const path of ['/no-such-page', '/workshop/extra', '/%E2%98%83']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found');
    await expect(page).toHaveTitle('Page not found · Bot Arena');
  }
  await page.getByRole('link', { name: 'Go to the home page' }).click();
  await expect(page).toHaveURL('/');
});

test('a workshop link with an unknown bot explains itself and leads to the bots', async ({
  page,
}) => {
  await page.goto('/workshop?bot=%3Cb%3Enobody&editor=blocks');
  await expect(page.getByText('This link asks for a bot that doesn’t exist.')).toBeVisible();
  await page.getByRole('link', { name: 'Choose a bot' }).click();
  await expect(page.getByRole('group', { name: 'Start from' })).toBeVisible();
});

test('a workshop link with an unknown editor type keeps the bot and offers both', async ({
  page,
}) => {
  for (const [link, editor] of [
    ['Build with blocks', 'blocks'],
    ['Write it as text', 'text'],
  ] as const) {
    await page.goto('/workshop?bot=sentry&editor=voice');
    await expect(page.getByText('This link doesn’t say how to edit the bot.')).toBeVisible();
    await page.getByRole('link', { name: link }).click();
    await expect(page).toHaveURL(`/workshop?bot=sentry&editor=${editor}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sentry');
  }
});

test('the font licenses are published with the fonts', async ({ request }) => {
  for (const font of ['barlow', 'chakra-petch', 'jetbrains-mono']) {
    const license = await request.get(`/fonts/${font}-OFL.txt`);
    expect(await license.text()).toContain('SIL OPEN FONT LICENSE Version 1.1');
  }
});
