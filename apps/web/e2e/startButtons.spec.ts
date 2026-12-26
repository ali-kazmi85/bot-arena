// The buttons that run a practice match: where they are in the block editor, and which of them play
// the same start.
import { expect, type Page } from '@playwright/test';
import { builtInBots } from '../../../packages/script/src/index.ts';
import {
  CHALLENGE_KEY,
  playedChallenge,
  progress,
  PROGRESS_KEY,
  put,
  RIVALS,
} from './challenges.ts';
import { asText } from './editorPage.ts';
import { boxOf, KEY, open, store } from './page.ts';
import {
  blockScript,
  edit,
  expectReplay,
  fresh,
  openAgainst,
  panel,
  run,
  same,
  seed,
  startTest,
  test,
  textScript,
  enterScript,
} from './practicePage.ts';

test.use({ viewport: { width: 1280, height: 800 } });

const scripts = { a: textScript('Mine', builtInBots[2].text), b: textScript('Other', 'shoot') };
const last = async (page: Page) =>
  (await page.getByText('Practice match, seed').innerText()).slice(-6);

/** Plays a match from a seed, and goes back to the script with “Edit line”. */
async function runAndEdit(page: Page, typed = '0000aa') {
  await seed(page).fill(typed);
  await run(page).click();
  await expectReplay(page, typed);
  await edit(page).click();
  await expect(seed(page)).toHaveValue(typed);
}

test('in the block editor, the buttons are in view before and after a match', async ({ page }) => {
  await store(page, { a: blockScript('Mine') });
  await openAgainst(page, 'Sentry');
  const expectInView = async () => {
    for (const button of [run(page), fresh(page), startTest(page)]) {
      await expect(button).toBeInViewport({ ratio: 1 });
    }
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    // The text copy of the script comes after them.
    expect((await boxOf(asText(page))).y).toBeGreaterThan((await boxOf(startTest(page))).bottom);
  };
  await expectInView();
  await runAndEdit(page);
  await expect(same(page)).toHaveCount(0);
  await expectInView();
  // With one more button.
  await seed(page).fill('0000bb');
  await expect(same(page)).toBeInViewport({ ratio: 1 });
  await expectInView();
  await page.reload();
  await expect(run(page)).toBeVisible();
  await expectInView();
});

test('“Same start” is there only while the field has another seed', async ({ page }) => {
  await store(page, scripts);
  await openAgainst(page, 'Sentry');
  await expect(same(page)).toHaveCount(0);
  await runAndEdit(page);
  await expect(same(page)).toHaveCount(0);
  for (const [typed, count] of [
    ['0000ab', 1],
    // The same seed, as pasted.
    [' 0000AA ', 0],
    // “Run match” would play nothing.
    ['', 1],
    ['not a seed', 1],
    ['0000aa', 0],
  ] as const) {
    await seed(page).fill(typed);
    await expect(same(page), typed).toHaveCount(count);
  }
  // Another opponent, or another script text, starts from the same places.
  await enterScript(page, 'move');
  await panel(page).getByRole('combobox').selectOption('Hunter');
  await expect(same(page)).toHaveCount(0);
  await page.reload();
  await expect(seed(page)).toHaveValue('0000aa');
  await expect(same(page)).toHaveCount(0);
  await seed(page).fill('0000ab');
  await same(page).click();
  await expectReplay(page, '0000aa');
});

test('another script offers the start of the last match', async ({ page }) => {
  await store(page, scripts);
  await openAgainst(page, 'Sentry');
  await runAndEdit(page);
  await open(page, '/workshop?script=b');
  await expect(seed(page)).not.toHaveValue('0000aa');
  await same(page).click();
  await expectReplay(page, '0000aa');
});

test('a match that was opened from Replays gives its own start', async ({ page }) => {
  await store(page, scripts);
  await openAgainst(page, 'Sentry');
  await runAndEdit(page, '0000aa');
  await runAndEdit(page, '0000bb');
  await page.getByRole('navigation').getByRole('link', { name: 'Replays' }).click();
  await page
    .getByRole('row')
    .getByRole('link', { name: /seed 0000aa/ })
    .click();
  await expectReplay(page, '0000aa');
  await edit(page).click();
  await expect(seed(page)).toHaveValue('0000aa');
  await expect(same(page)).toHaveCount(0);
  await seed(page).fill('0000bb');
  await same(page).click();
  await expectReplay(page, '0000aa');
});

test('a test of 10 starts doesn’t change which start is the same', async ({ page }) => {
  await store(page, scripts);
  await openAgainst(page, 'Sentry');
  await startTest(page).click();
  await expect(panel(page).getByRole('status')).toContainText(/\d+ wins?, /);
  // No match was run yet.
  await expect(same(page)).toHaveCount(0);
  await runAndEdit(page);
  await startTest(page).click();
  await expect(panel(page).getByRole('status')).toContainText(/\d+ wins?, /);
  await expect(same(page)).toHaveCount(0);
});

test('a test before the first match leaves no “Same start”, also after a reload', async ({
  page,
}) => {
  await store(page, scripts);
  await openAgainst(page, 'Sentry');
  await seed(page).fill('0000aa');
  await startTest(page).click();
  await expect(panel(page).getByRole('status')).toContainText(/\d+ wins?, /);
  await page.reload();
  // What was typed is still there, and so is the opponent.
  await expect(seed(page)).toHaveValue('0000aa');
  await expect(panel(page).getByRole('combobox')).toHaveValue('sentry');
  await seed(page).fill('0000bb');
  await expect(fresh(page)).toBeVisible();
  await expect(same(page)).toHaveCount(0);
  // From the first match on, it's there.
  await runAndEdit(page, '0000bb');
  await seed(page).fill('0000cc');
  await same(page).click();
  await expectReplay(page, '0000bb');
});

test('a match of a rival’s challenge gives its own start', async ({ page }) => {
  await put(page, {
    [`${KEY}a`]: scripts.a,
    [`${CHALLENGE_KEY}patrol`]: playedChallenge(10, 'patrol'),
    [PROGRESS_KEY]: progress(),
  });
  await open(page, RIVALS);
  await page
    .getByRole('list', { name: 'Matches of the challenge' })
    .getByRole('link')
    .nth(3)
    .click();
  await expect(page.getByText('seed 0000a3')).toBeVisible();
  await edit(page).click();
  await expect(seed(page)).toHaveValue('0000a3');
  await expect(same(page)).toHaveCount(0);
  await seed(page).fill('0000aa');
  await same(page).click();
  await expectReplay(page, '0000a3');
});

test('“Run match, new start” says and does it, also with a bad seed', async ({ page }) => {
  await store(page, scripts);
  await openAgainst(page, 'Sentry');
  await runAndEdit(page);
  await expect(panel(page).getByRole('button', { name: 'New start', exact: true })).toHaveCount(0);
  await seed(page).fill('');
  await run(page).click();
  await expect(panel(page)).toContainText('Type a seed, or press “Run match, new start”.');
  await fresh(page).click();
  await expectReplay(page, '');
  expect(await last(page)).not.toBe('0000aa');
});
