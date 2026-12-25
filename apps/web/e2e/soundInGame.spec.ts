// Sound effects in the game itself: what is remembered, what is downloaded, and the page where a
// developer compares versions of each sound.
import { resolve } from 'node:path';
import { expect, test as plainTest, type Page } from '@playwright/test';
import { createServer } from 'vite';
import { builtInBots } from '../../../packages/script/src/index.ts';
import { createFakeAudio, type FakeAudio } from '../src/replay/sound/fakeAudio.ts';
import { RECIPES } from '../src/replay/sound/recipes.ts';
import { render } from '../src/replay/sound/synth.ts';
import { open, store, stored } from './page.ts';
import {
  expectReplay,
  fill,
  run,
  seed,
  startTest,
  stopAndShow,
  test,
  timeline,
  textScript,
  view,
} from './practicePage.ts';

declare global {
  interface Window {
    audio: FakeAudio;
  }
}

const KEY = 'bot-arena:sound';
const ON = JSON.stringify({ isOn: true, volume: 40 });
const sound = (page: Page) => page.getByRole('switch', { name: 'Sound', exact: true });
const volume = (page: Page) => page.getByRole('slider', { name: 'Volume' });
const speed = (page: Page) => page.getByRole('combobox', { name: 'Speed' });
const played = (page: Page) => page.evaluate(() => window.audio.played.map(({ length }) => length));
const lengthOf = (name: keyof typeof RECIPES) => render(RECIPES[name]).length;

const useStandIn = (page: Page) =>
  page.addInitScript(`window.audio = (${createFakeAudio.toString()})(() => performance.now());
window.AudioContext = window.audio.AudioContext;`);

/** Runs a match that the player loses on turn 27. */
async function runMatch(page: Page) {
  await open(page, '/workshop?script=a');
  await seed(page).fill('000004');
  await run(page).click();
  await expectReplay(page, '000004');
  await stopAndShow(page);
}
const scripts = { a: textScript('Mine', builtInBots[2].text) };

test('the choice and the volume are there after a reload, and in the next match', async ({
  page,
}) => {
  await useStandIn(page);
  await store(page, scripts);
  await runMatch(page);
  await expect(sound(page)).toHaveAttribute('aria-checked', 'false');
  await sound(page).click();
  await volume(page).fill('40');
  expect((await stored(page))[KEY]).toBe(ON);
  await page.reload();
  await expect(sound(page)).toHaveAttribute('aria-checked', 'true');
  await expect(volume(page)).toHaveValue('40');
  // Nothing is made before the player has done something here.
  expect(await page.evaluate(() => window.audio.made)).toBe(0);
  await runMatch(page);
  await expect(volume(page)).toHaveValue('40');
  await sound(page).click();
  await page.reload();
  await expect(sound(page)).toHaveAttribute('aria-checked', 'false');
  await sound(page).click();
  await expect(volume(page)).toHaveValue('40');
});

test('a practice match that is lost ends with the sound for that', async ({ page }) => {
  await useStandIn(page);
  await store(page, { ...scripts });
  await runMatch(page);
  await view(page, '2D grid').click();
  await sound(page).click();
  await speed(page).selectOption('4x');
  await view(page, 'Play').click();
  await expect(page.getByText(/^Turn (\d+) of \1$/)).toBeVisible();
  await expect.poll(async () => (await played(page)).at(-1)).toBe(lengthOf('end'));
  expect(await page.evaluate(() => window.audio.atOnce())).toBeLessThanOrEqual(4);
});

test('with full storage, sound works until a reload', async ({ page }) => {
  await useStandIn(page);
  await store(page, scripts);
  await runMatch(page);
  await fill(page);
  await sound(page).click();
  await expect(volume(page)).toBeVisible();
  await view(page, 'Play').click();
  await page.goBack();
  await expect(run(page)).toBeVisible();
  // Leaving the page gave the audio back.
  await expect.poll(() => page.evaluate(() => window.audio.open)).toBe(0);
  await page.goForward();
  await expect(sound(page)).toHaveAttribute('aria-checked', 'true');
  await page.reload();
  await expect(sound(page)).toHaveAttribute('aria-checked', 'false');
});

test('matches of a test of ten starts have sound too, one after the other', async ({ page }) => {
  await useStandIn(page);
  await store(page, scripts);
  await open(page, '/workshop?script=a');
  await startTest(page).click();
  const marks = page.getByRole('list', { name: 'Matches of the test' }).getByRole('link');
  await expect(marks).toHaveCount(10);
  await marks.first().click();
  await sound(page).click();
  await view(page, 'Play').click();
  for (const index of [1, 2]) {
    await marks.nth(index).click();
    await expect(marks.nth(index)).toHaveAttribute('aria-current', 'page');
    await expect(sound(page)).toHaveAttribute('aria-checked', 'true');
    await view(page, 'Play').click();
    // The one before has closed its own.
    await expect.poll(() => page.evaluate(() => window.audio.open)).toBe(1);
  }
  // Some of them last 200 turns, so only the last one is played.
  const last = Number(await timeline(page).getAttribute('max'));
  await timeline(page).fill(String(last - 1));
  await view(page, 'Play').click();
  await expect(page.getByText(/^Turn (\d+) of \1$/)).toBeVisible();
  const ends = [lengthOf('win'), lengthOf('end')];
  await expect.poll(async () => ends.includes((await played(page)).at(-1) ?? 0)).toBe(true);
  expect((await played(page)).filter((length) => ends.includes(length))).toHaveLength(1);
});

test('its code is downloaded only once sound is on, and says so if it can’t be', async ({
  page,
}) => {
  await useStandIn(page);
  const asked: string[] = [];
  let isOffline = true;
  await page.route(/\/assets\/mixer-[^/]*\.js$/, (route) => {
    asked.push(route.request().url());
    return isOffline ? route.abort() : route.continue();
  });
  await store(page, scripts);
  await runMatch(page);
  await view(page, 'Play').click();
  await expect(page.getByText(/^Turn 2 of \d+$/)).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(asked).toEqual([]);
  await sound(page).click();
  const note = page.getByRole('main').getByRole('alert');
  await expect(note).toHaveText(
    'The sounds couldn’t be loaded. Check your connection and try again.',
  );
  await expect(sound(page)).toHaveAttribute('aria-checked', 'false');
  expect(asked).toHaveLength(1);
  isOffline = false;
  await sound(page).click();
  await expect(note).toHaveCount(0);
  await speed(page).selectOption('4x');
  await expect
    .poll(async () => (await played(page)).length, { timeout: 30_000 })
    .toBeGreaterThan(0);
});

plainTest(
  'the page to compare the sounds is there with `pnpm dev`, and plays every version',
  async ({ page }, info) => {
    const root = resolve(import.meta.dirname, '..');
    const server = await createServer({
      configFile: resolve(root, 'vite.config.ts'),
      root,
      cacheDir: info.outputPath('vite'),
      logLevel: 'error',
      server: { port: 0, strictPort: false, hmr: false, watch: null },
    });
    try {
      await server.listen();
      await useStandIn(page);
      const address = server.resolvedUrls?.local[0] ?? '';
      await page.goto(`${address}dev/sounds.html`);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Compare the sounds');
      for (const title of ['Shot', 'Hit', 'Pickup', 'Failed move', 'Win', 'Draw or loss']) {
        const versions = page.getByRole('region', { name: title, exact: true }).getByRole('button');
        await expect(versions).toHaveCount(3);
        const { length } = await played(page);
        for (const version of await versions.all()) await version.click();
        expect(new Set((await played(page)).slice(length)).size, title).toBe(3);
      }
      expect((await played(page)).filter((_, index) => index % 3 === 0)).toEqual(
        (['shot', 'hit', 'pickup', 'move-failed', 'win', 'end'] as const).map(lengthOf),
      );
    } finally {
      await server.close();
    }
  },
);
