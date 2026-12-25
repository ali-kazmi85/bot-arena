// When the game hides how a match ended: right after it was run, and never where that is known.
import { expect, type Page } from '@playwright/test';
import { builtInBots } from '../../../packages/script/src/index.ts';
import { store } from './page.ts';
import {
  code,
  edit,
  expectReplay,
  fresh,
  heading,
  run,
  same,
  seed,
  startTest,
  test,
  textScript,
  timeline,
  view,
  openAgainst,
} from './practicePage.ts';

test.use({ viewport: { width: 1440, height: 1000 } });

const HIDDEN = 'Mine against Sentry';
const LOST = 'You lost to Sentry on turn 27';
/** Three turns, and then the one with the first hit, on turn 25. */
const OPENS_AT = 'Turn 21 of 27';
const counter = (page: Page) =>
  page.getByRole('region', { name: 'Replay' }).locator('p:has(> strong)');
const result = (page: Page) => view(page, 'Show result');
const scripts = { a: textScript('Mine', builtInBots[2].text) };

async function runMatch(page: Page) {
  await store(page, scripts);
  await openAgainst(page, 'Sentry');
  await seed(page).fill('000004');
  await run(page).click();
  await expectReplay(page, '000004');
}

/** It has been on the screen for longer than it takes to start by itself. */
async function expectNoStart(page: Page) {
  await expect(counter(page)).toHaveText('Start');
  await page.evaluate(
    () =>
      new Promise((done) => {
        requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done)));
      }),
  );
  await expect(counter(page)).toHaveText('Start');
  await expect(view(page, 'Play')).toBeVisible();
}

test('a match that was just run tells nothing, not even for a moment, until it’s over', async ({
  page,
}) => {
  await store(page, scripts);
  await openAgainst(page, 'Sentry');
  await seed(page).fill('000004');
  await page.evaluate(() => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    const main = document.querySelector('main');
    const look = () => {
      if (!document.querySelector('[aria-label=Replay]')) return;
      const names = [...document.querySelectorAll('main *')].flatMap((one) =>
        ['aria-label', 'aria-valuetext', 'title', 'max'].map(
          (name) => `${name}: ${one.getAttribute(name)}`,
        ),
      );
      const h1 = document.querySelector('h1')?.textContent ?? '';
      seen.push([h1, document.title, main?.textContent, ...names].join(' '));
    };
    new MutationObserver(look).observe(document, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
    });
  });
  await run(page).click();
  await expectReplay(page, '000004');
  // Nobody presses anything.
  await expect(heading(page)).toHaveText(LOST, { timeout: 60_000 });
  await expect(counter(page)).toHaveText('Turn 27 of 27');
  const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
  const known = seen.findIndex((text) => text.startsWith(LOST));
  expect(known).toBeGreaterThan(20);
  const telling = /lost|beat|\bwon\b|destroyed|draw|drew| of 27|max: 27|to jump to it/;
  expect(seen.slice(0, known).filter((text) => telling.test(text))).toEqual([]);
  await expect(page).toHaveTitle('Mine against Sentry · Bot Arena');
});

test('“Same start” and “Run match, new start” hide the result too', async ({ page }) => {
  await runMatch(page);
  for (const button of [same(page), fresh(page)]) {
    await edit(page).click();
    await seed(page).fill('0000aa');
    await button.click();
    await expect(heading(page)).toHaveText(HIDDEN);
    await expect(view(page, 'Pause')).toBeVisible();
  }
});

test('a reload keeps the secret and waits, and one after the result shows it', async ({ page }) => {
  await runMatch(page);
  await expect(counter(page)).toHaveText('Turn 2');
  await page.reload();
  await expect(heading(page)).toHaveText(HIDDEN);
  await expectNoStart(page);
  await result(page).click();
  await expect(heading(page)).toHaveText(LOST);
  await page.reload();
  await expect(heading(page)).toHaveText(LOST);
  await expect(counter(page)).toHaveText(OPENS_AT);
  await expect(view(page, 'Watch from the beginning')).toBeVisible();
});

test('Back and Forward keep the secret, the turn and the markers, until it has been told', async ({
  page,
}) => {
  await runMatch(page);
  await view(page, 'Pause').click();
  await timeline(page).fill('26');
  const markers = page.getByRole('list', { name: 'Key moments' }).getByRole('button');
  await expect(markers).toHaveCount(2);
  await timeline(page).fill('9');
  await edit(page).click();
  await expect(code(page)).toBeFocused();
  await page.goBack();
  await expect(heading(page)).toHaveText(HIDDEN);
  await expect(counter(page)).toHaveText('Turn 9');
  await expect(markers).toHaveCount(2);
  // It doesn't start again by itself.
  await expect(view(page, 'Play')).toBeVisible();
  // Not even if it was left at the start.
  await timeline(page).fill('0');
  await edit(page).click();
  await expect(run(page)).toBeVisible();
  await page.goBack();
  await expect(heading(page)).toHaveText(HIDDEN);
  await expectNoStart(page);
  await page.keyboard.press('End');
  await expect(heading(page)).toHaveText(LOST);
  await page.goBack();
  await expect(run(page)).toBeVisible();
  await page.goForward();
  await expect(heading(page)).toHaveText(LOST);
  await expect(counter(page)).toHaveText('Turn 27 of 27');
});

test('the address alone shows the result, in another tab and from the list of matches', async ({
  page,
}) => {
  await runMatch(page);
  await expect(heading(page)).toHaveText(HIDDEN);
  const other = await page.context().newPage();
  await other.goto(page.url());
  await expect(heading(other)).toHaveText(LOST);
  await expect(counter(other)).toHaveText(OPENS_AT);
  await other.close();
  await page.getByRole('navigation').getByRole('link', { name: 'Replays' }).click();
  await expect(page.getByRole('table')).toContainText('Loss on turn 27');
  await page.getByRole('table').getByRole('link').click();
  await expect(heading(page)).toHaveText(LOST);
  await expect(counter(page)).toHaveText(OPENS_AT);
  await expect(view(page, 'Play')).toBeVisible();
});

test('a match of a test of ten starts shows its result, as its letter does', async ({ page }) => {
  await store(page, scripts);
  await openAgainst(page, 'Sentry');
  await startTest(page).click();
  const marks = page.getByRole('list', { name: 'Matches of the test' }).getByRole('link');
  await expect(marks).toHaveCount(10);
  for (const index of [0, 5, 9]) {
    await marks.nth(index).click();
    await expect(heading(page)).toHaveText(/^You (beat|lost to|drew with) Sentry on turn/);
    await expect(result(page)).toHaveCount(0);
    await expect(view(page, 'Play')).toBeVisible();
  }
});

test('with reduced motion, a match that was just run waits, with its result hidden', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await runMatch(page);
  await expect(view(page, 'Play')).toBeVisible();
  await expect(counter(page)).toHaveText('Start');
  await expect(heading(page)).toHaveText(HIDDEN);
  await expect(page.getByRole('checkbox', { name: 'Steady speed' })).toBeChecked();
});
