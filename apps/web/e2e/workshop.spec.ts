import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { builtInPrograms, parseScript } from '../../../packages/script/src/index.ts';
import { layoutProblems, open, textSmallerThan } from './page.ts';

const KEY = 'bot-arena:script:';
const hunterLink = '/workshop?bot=hunter&editor=blocks';

const heading = (page: Page) => page.getByRole('heading', { level: 1 });
/** The words beside the open script's name. The list beside the editor says similar things. */
const description = (page: Page) => page.locator('h1 + p');
const scriptNames = (page: Page) =>
  page.getByRole('list', { name: 'Your scripts' }).getByRole('link');

const textScript = (name: string, text: string) =>
  JSON.stringify({ format: 1, name, content: { type: 'text', text } });

/** Changes storage as another tab does, from one that shows nothing of the app. */
async function elsewhere(page: Page, changes: Record<string, string | null>) {
  const other = await page.context().newPage();
  await other.goto('/fonts/barlow-OFL.txt');
  await other.evaluate(
    ([prefix, entries]) => {
      for (const [id, data] of entries) {
        if (data === null) localStorage.removeItem(prefix + id);
        else localStorage.setItem(prefix + id, data);
      }
    },
    [KEY, Object.entries(changes)] as const,
  );
  await other.close();
}

test('scripts survive a refresh and a new visit, and a link doesn’t pile up copies', async ({
  page,
}) => {
  await open(page, hunterLink);
  await page.reload();
  await expect(heading(page)).toHaveText('Hunter');
  await page.goto(hunterLink);
  await expect(heading(page)).toHaveText('Hunter');
  await page.goto('/workshop?bot=hunter&editor=text');
  await expect(description(page)).toHaveText('Text script, saved in this browser');

  const visit = await page.context().newPage();
  await page.close();
  await open(visit, '/workshop');
  await expect(scriptNames(visit)).toHaveText(['Hunter', 'Hunter']);

  await visit.getByRole('button', { name: 'Rename Hunter, block script' }).click();
  await visit.getByRole('textbox', { name: 'Name' }).fill('Mine');
  await visit.keyboard.press('Enter');
  await expect(scriptNames(visit)).toHaveText(['Hunter', 'Mine']);
  // The renamed one is the player's, so the link makes a new one.
  await visit.goto(hunterLink);
  await expect(heading(visit)).toHaveText('Hunter');
  await visit.goto('/workshop');
  await expect(scriptNames(visit)).toHaveText(['Hunter', 'Hunter', 'Mine']);
});

test('a refresh and Back keep an edited script open', async ({ page }) => {
  await open(page, '/workshop?bot=sentry&editor=text');
  const key = await page.evaluate(() => localStorage.key(0) ?? '');
  await elsewhere(page, { [key.slice(KEY.length)]: textScript('Sentry', '# edited\nshoot') });
  // The other tab's change shows here at once.
  await expect(page.getByText('# edited')).toBeVisible();
  await page.reload();
  await expect(page.getByText('# edited')).toBeVisible();
  await page.getByRole('link', { name: 'Manage your scripts' }).click();
  await page.goBack();
  await expect(page.getByText('# edited')).toBeVisible();
});

test('a player can export, rename and delete by keyboard', async ({ page }) => {
  const written = '# é 🤖, not finished\r\nloop {\r\n  mvoe';
  await elsewhere(page, { a: textScript('CON', written), b: textScript('Other', 'move') });
  await open(page, hunterLink);
  await expect(
    page.getByRole('complementary').getByRole('link', { name: 'Hunter' }),
  ).toHaveAttribute('aria-current', 'page');

  const download = async (press: () => Promise<void>) => {
    const started = page.waitForEvent('download');
    await press();
    const file = await started;
    return { name: file.suggestedFilename(), text: await readFile(await file.path(), 'utf8') };
  };
  const blocks = await download(async () => {
    await page.getByRole('button', { name: 'Export file' }).focus();
    await page.keyboard.press('Enter');
  });
  expect(blocks.name).toBe('Hunter.txt');
  expect(parseScript(blocks.text).program).toEqual(builtInPrograms.hunter);

  await page.getByRole('link', { name: 'Manage your scripts' }).click();
  const text = await download(() =>
    page.getByRole('button', { name: 'Export file of CON, text script' }).press('Enter'),
  );
  expect(text).toEqual({ name: '_CON.txt', text: written });

  const rename = page.getByRole('button', { name: 'Rename CON, text script' });
  await rename.press('Enter');
  const field = page.getByRole('textbox', { name: 'Name' });
  await expect(field).toBeFocused();
  for (const [name, problem] of [
    ['  ', 'Type a name with at least one letter or digit.'],
    ['x'.repeat(41), 'this one has 41.'],
    ['other', 'You already have a text script with this name.'],
  ] as const) {
    await field.fill(name);
    await page.keyboard.press('Enter');
    await expect(field).toHaveAccessibleDescription(new RegExp(problem));
  }
  await page.keyboard.press('Escape');
  await expect(rename).toBeFocused();
  await rename.press('Enter');
  await field.fill(' <b>Hunter</b> ');
  await page.keyboard.press('Enter');
  await expect(scriptNames(page)).toHaveText(['<b>Hunter</b>', 'Hunter', 'Other']);

  const remove = page.getByRole('button', { name: 'Delete Other' });
  await remove.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Delete “Other”?' });
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  // A second Enter, or a key held down, doesn't delete it.
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(remove).toBeFocused();
  await remove.press('Enter');
  await page.keyboard.press('Escape');
  await expect(remove).toBeFocused();
  await expect(scriptNames(page)).toHaveCount(3);
  await remove.press('Enter');
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).press('Enter');
  await expect(page.getByText('Deleted “Other”.')).toBeVisible();
  await expect(scriptNames(page)).toHaveText(['<b>Hunter</b>', 'Hunter']);
  // Not lost with the button that opened the dialog.
  await expect(page.locator(':focus')).toContainText('Your scripts');
  await page.reload();
  await expect(scriptNames(page)).toHaveText(['<b>Hunter</b>', 'Hunter']);
});

test('a dialog opened right after another one closed stays open', async ({ page }) => {
  await elsewhere(page, { a: textScript('Mine', 'move') });
  await open(page, '/workshop');
  for (const name of ['Rename Mine', 'Delete Mine']) {
    const button = page.getByRole('button', { name });
    await button.click();
    // Both before the browser tells the page that the first one closed.
    await button.evaluate((element: HTMLElement) => {
      document.querySelector('dialog')?.close();
      element.click();
    });
    await page.evaluate(() => new Promise((done) => setTimeout(done, 100)));
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
});

test('damaged and newer data is shown, kept and deleted only on request', async ({ page }) => {
  const newer = JSON.stringify({ format: 99, name: 'Later' });
  await elsewhere(page, { a: textScript('Fine', 'move'), bad: '{"format":1,', later: newer });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await open(page, '/workshop?script=bad');
  await expect(heading(page)).toHaveText('This script can’t be read');
  await page.getByRole('link', { name: 'See your scripts' }).click();
  await expect(scriptNames(page)).toHaveText(['Fine']);
  const unreadable = page.getByRole('list', { name: 'Scripts that can’t be read' });
  await expect(unreadable.getByRole('listitem')).toHaveCount(2);
  await expect(unreadable).toContainText('damaged or from an old version');
  await expect(unreadable).toContainText('A newer version of the game saved it.');

  const started = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export data of unknown name' }).click();
  expect(await readFile(await (await started).path(), 'utf8')).toBe('{"format":1,');
  await page.getByRole('button', { name: 'Delete unknown name' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(unreadable.getByRole('listitem')).toHaveCount(1);

  await page.getByRole('link', { name: 'Fine' }).click();
  await expect(page.getByText('One more can’t be read.')).toBeVisible();
  expect(await page.evaluate((key) => localStorage.getItem(key), `${KEY}later`)).toBe(newer);
  expect(errors).toEqual([]);
});

test('full storage is reported, and the script is saved once there is room', async ({ page }) => {
  await open(page, '/workshop');
  await page.evaluate(() => {
    for (let size = 8_000_000; size >= 1; size = Math.floor(size / 2)) {
      try {
        for (let part = 0; ; part += 1)
          localStorage.setItem(`fill ${size} ${part}`, 'x'.repeat(size));
      } catch {
        // No room for this size, so go on with half of it.
      }
    }
  });

  await page.goto(hunterLink);
  await expect(heading(page)).toHaveText('Hunter');
  await expect(page.getByRole('alert')).toContainText(
    'no room left for the game, so your changes aren’t being saved',
  );
  await expect(description(page)).toHaveText('Block script, not saved');

  await page.evaluate(() => {
    for (const key of Object.keys(localStorage))
      if (key.startsWith('fill')) localStorage.removeItem(key);
  });
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(description(page)).toHaveText('Block script, saved in this browser');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.goto('/workshop');
  await expect(scriptNames(page)).toHaveText(['Hunter']);
});

test('blocked storage is reported, and a refresh still opens the bot', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get: () => {
        throw new DOMException('Blocked', 'SecurityError');
      },
    });
  });
  await open(page, '/workshop');
  const message = 'doesn’t let the game store anything, so your changes aren’t being saved';
  await expect(page.getByRole('alert')).toContainText(message);
  await page.goto(hunterLink);
  for (let visit = 0; visit < 2; visit += 1) {
    await expect(heading(page)).toHaveText('Hunter');
    await expect(page.getByRole('alert')).toContainText(message);
    await page.reload();
  }
});

test('a script deleted in another tab stays on screen and can be saved again', async ({ page }) => {
  await elsewhere(page, { a: textScript('Mine', 'shoot') });
  await open(page, '/workshop?script=a');
  await elsewhere(page, { a: null });
  await expect(page.getByRole('alert')).toContainText('deleted or damaged outside this tab');
  await expect(description(page)).toHaveText('Text script, not saved');
  await expect(page.getByText('shoot', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Save it again' }).click();
  await expect(description(page)).toHaveText('Text script, saved in this browser');
  await page.reload();
  await expect(heading(page)).toHaveText('Mine');

  await page.goto('/workshop?script=a');
  await expect(heading(page)).toHaveText('Script not found');
});

test('if two tabs change a script, the player hears where their version is, and if it’s saved', async ({
  page,
}) => {
  // Only this tab can't store anything, so its new script is a change that waits.
  await page.addInitScript(() => {
    const store = Reflect.get(Storage.prototype, 'setItem');
    Storage.prototype.setItem = () => {
      throw new DOMException('Full', 'QuotaExceededError');
    };
    window.addEventListener('make-room', () => {
      Storage.prototype.setItem = store;
    });
  });
  await open(page, '/workshop?bot=sentry&editor=text');
  await expect(description(page)).toHaveText('Text script, not saved');
  const id = await page.evaluate(() => {
    const { usr } = history.state as { usr: { script: string } };
    return usr.script;
  });
  await elsewhere(page, { [id]: textScript('Sentry', '# theirs') });
  await expect(page.getByText('# theirs')).toBeVisible();
  const alerts = page.getByRole('alert');
  const panel = page.getByRole('complementary').getByRole('listitem');
  await expect(alerts).toHaveCount(2);
  await expect(alerts.first()).toContainText('so your changes aren’t being saved');
  await expect(alerts.last()).toContainText('Yours is a separate script now, but it isn’t saved.');
  await expect(panel).toHaveText(['SentryText script', 'Sentry 2Text script, not saved']);

  await page.evaluate(() => window.dispatchEvent(new Event('make-room')));
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(alerts).toHaveCount(1);
  await expect(alerts).toContainText('Yours is saved as a separate script.');
  await expect(panel).toHaveText(['SentryText script', 'Sentry 2Text script']);
  await page.getByRole('link', { name: 'Open your version' }).click();
  await expect(heading(page)).toHaveText('Sentry 2');
  await expect(description(page)).toHaveText('Text script, saved in this browser');
  await expect(page.getByText('turn right')).toBeVisible();

  // Without the copy, there is nothing left to say about it.
  await page.getByRole('link', { name: 'Manage your scripts' }).click();
  await page.getByRole('button', { name: 'Delete Sentry 2' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('link', { name: 'Sentry' }).click();
  await expect(page.getByText('# theirs')).toBeVisible();
  await expect(alerts).toHaveCount(0);
});

test('a block script too big for a text file is exported whole, and the player is told', async ({
  page,
}) => {
  const branches = Array.from({ length: 499 }, (_, index) => ({
    condition: { id: index + 2, sensor: 'radar', value: 'behind' },
    body: [],
  }));
  const program = { astVersion: 1, body: [{ id: 1, type: 'if', branches, else: null }] };
  const content = { type: 'blocks', program };
  await elsewhere(page, { a: JSON.stringify({ format: 1, name: 'Big', content }) });
  for (const path of ['/workshop', '/workshop?script=a']) {
    await open(page, path);
    const started = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export file' }).click();
    const text = await readFile(await (await started).path(), 'utf8');
    expect(text.match(/radar is behind/g)).toHaveLength(499);
    await expect(page.getByRole('alert')).toContainText(
      `at ${text.length.toLocaleString('en-US')} bytes it’s over the 10 KB limit`,
    );
  }
});

test('scripts go nowhere but this browser', async ({ page }) => {
  const sent: string[] = [];
  page.on('request', (request) =>
    sent.push(`${request.method()} ${request.url()} ${request.postData() ?? ''}`),
  );
  page.on('console', (message) => sent.push(message.text()));
  await elsewhere(page, { a: textScript('Secret name', '# secret plan') });
  await open(page, '/workshop');
  await page.getByRole('link', { name: 'Secret name' }).click();
  await expect(page.getByText('# secret plan')).toBeVisible();
  await page.reload();
  await expect(page.getByText('# secret plan')).toBeVisible();
  expect(sent.length).toBeGreaterThan(0);
  expect(sent.filter((line) => /secret|plan/i.test(line))).toEqual([]);
  expect(page.url()).not.toMatch(/secret|plan/i);
});

test('long names and text fit, also on a phone', async ({ page }) => {
  await elsewhere(page, {
    a: textScript('W'.repeat(40), 'x'.repeat(500)),
    b: textScript('Short', 'move'),
    bad: '{',
  });
  for (const width of [1350, 1024, 390]) {
    await page.setViewportSize({ width, height: 800 });
    for (const path of ['/workshop', '/workshop?script=a']) {
      await open(page, path);
      // The site's header isn't made for phones yet, so only the workshop has to fit.
      if (width === 390) await page.addStyleTag({ content: 'header { display: none !important }' });
      expect(await layoutProblems(page), `${path} at ${width} px`).toEqual([]);
      expect(await textSmallerThan(page, 15)).toEqual([]);
    }
  }
});
