// What the tests of practice matches share.
import { expect, test as base, type Locator, type Page } from '@playwright/test';
import { builtInPrograms } from '../../../packages/script/src/index.ts';
import { open, stored } from './page.ts';

export const MATCH_KEY = 'bot-arena:practice:';

/** Fails a test if the page asks the API for anything, logs anything or has an error. */
export const test = base.extend<{ quiet: undefined }>({
  quiet: [
    async ({ context }, use) => {
      const heard: string[] = [];
      context.on('request', (request) => {
        const { pathname, origin } = new URL(request.url());
        if (/^\/api(\/|$)/i.test(pathname) || origin !== base.info().project.use.baseURL) {
          if (!request.url().startsWith('data:')) heard.push(request.url());
        }
      });
      context.on('console', (message) => {
        // About a file that the browser couldn't get, which some tests cause, or about its own work
        // to show 3D graphics without a graphics card.
        const isExpected = /^(TypeError: )?Failed to (load|fetch)|GPU stall due to ReadPixels/;
        if (!isExpected.test(message.text())) heard.push(message.text());
      });
      context.on('weberror', (error) => heard.push(error.error().message));
      await use(undefined);
      expect(heard).toEqual([]);
    },
    { auto: true },
  ],
});
export const textScript = (name: string, text: string) =>
  JSON.stringify({ format: 1, name, content: { type: 'text', text } });
export const blockScript = (
  name: string,
  content: object = { program: builtInPrograms.hunter },
) => {
  const format = 'draft' in content ? 2 : 1;
  return JSON.stringify({ format, name, content: { type: 'blocks', ...content } });
};

export const panel = (page: Page) => page.getByRole('form', { name: 'Practice match' });
export const run = (page: Page) =>
  panel(page).getByRole('button', { name: 'Run match', exact: true });
export const seed = (page: Page) => panel(page).getByRole('textbox', { name: 'Seed' });
export const same = (page: Page) => panel(page).getByRole('button', { name: 'Same start' });
export const fresh = (page: Page) =>
  panel(page).getByRole('button', { name: 'Run match, new start' });
export const startTest = (page: Page) =>
  panel(page).getByRole('button', { name: 'Test 10 starts' });
export const opponent = (page: Page) => panel(page).getByRole('combobox', { name: 'Opponent' });
/** Opens a script in the workshop, for a match against another bot than a new player's first. */
export async function openAgainst(page: Page, name: string, path = '/workshop?script=a') {
  await open(page, path);
  await opponent(page).selectOption(name);
}
/** Its label says that it's disabled, so Playwright would wait. A player can press it all the same. */
export const press = (button: Locator) => button.click({ force: true });
export const workspace = (page: Page) => page.getByRole('region', { name: 'Blocks workspace' });
export const heading = (page: Page) => page.getByRole('heading', { level: 1 });
export const code = (page: Page) => page.getByRole('textbox', { name: 'Script' });
/**
 * Replaces the whole text of a script, as a player does. Playwright's `fill` selects it without a
 * key. CodeMirror hears of that a moment later, and until then, a check that it still had to do
 * after an earlier focus puts the old cursor back, so the text would go in there (#136).
 */
export async function enterScript(page: Page, text: string) {
  await code(page).press('ControlOrMeta+a');
  if (text === '') await page.keyboard.press('Backspace');
  else await page.keyboard.insertText(text);
}
export const timeline = (page: Page) => page.getByRole('slider', { name: 'Turn' });
export const canvas = (page: Page) => page.getByRole('img', { name: 'health' }).locator('canvas');
export const view = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
export const edit = (page: Page) => page.getByRole('link', { name: /^Edit (line|script)/ });
export const expectReplay = async (page: Page, of: string) => {
  await expect(page.getByText(`Practice match, seed ${of}`)).toBeVisible();
  await expect(page).toHaveURL(/\/replays\/practice\/[\da-f]{16}$/);
};
/** Takes a match that was just run back to its start, and shows its result. */
export async function stopAndShow(page: Page) {
  await view(page, 'Pause').click();
  await timeline(page).fill('0');
  await view(page, 'Show result').click();
}
export const matchesIn = async (page: Page) =>
  Object.keys(await stored(page)).filter((key) => key.startsWith(MATCH_KEY));

/** Changes storage as another tab does. */
export async function elsewhere(page: Page, change: (key: string) => void, key: string) {
  const other = await page.context().newPage();
  await other.goto('/fonts/barlow-OFL.txt');
  await other.evaluate(change, key);
  await other.close();
}

/** Fills the browser's storage until not one more character fits. */
export const fill = (page: Page) =>
  page.evaluate(() => {
    for (let size = 8_000_000; size >= 1; size = Math.floor(size / 2)) {
      try {
        for (let part = 0; ; part += 1)
          localStorage.setItem(`fill ${size} ${part}`, 'x'.repeat(size));
      } catch {
        // No room for this size, so go on with half of it.
      }
    }
  });
