// What the blocks do, in the block editor. `language.test.ts` checks that what it says is true.
import { expect, test, type Page } from '@playwright/test';
import { language } from '../src/pages/workshop/language.ts';
import { drag, drawnAll, expectText, problems, text, workspace } from './editorPage.ts';
import { boxOf, open, stored, textSmallerThan, watchLeaks } from './page.ts';

test.use({ viewport: { width: 1280, height: 800 }, hasTouch: true });

const ADDRESS = '/workshop?bot=hunter&editor=blocks';
const button = (page: Page) => page.getByRole('button', { name: 'What the blocks do' });
const help = (page: Page) => page.getByRole('region', { name: 'What the blocks do' });
const close = (page: Page) => help(page).getByRole('button', { name: 'Close' });

test('says what each sensor looks at and answers, and how far a shot goes, over the workspace', async ({
  page,
}) => {
  await open(page, ADDRESS);
  const places = async () => [
    await boxOf(page.locator('.injectionDiv')),
    await boxOf(page.locator('.blocklyFlyout')),
    await boxOf(workspace(page).locator('.shoot.blocklyDraggable')),
  ];
  await drawnAll(page);
  const before = await places();
  const saved = await stored(page);
  await expect(button(page)).toBeInViewport({ ratio: 1 });
  await expect(button(page)).toHaveAttribute('aria-expanded', 'false');
  await button(page).click();
  await expect(button(page)).toHaveAttribute('aria-expanded', 'true');

  // Each block by its name in the palette, and nothing that only the text editor has.
  await expect(help(page).locator('dt')).toHaveText(language.map(({ block }) => block));
  await expect(help(page)).not.toContainText('{');
  await expect(help(page)).not.toContainText('No number');
  for (const block of ['scan is …', 'radar is …', 'shoot']) {
    const { about, answers = [], after } = language.find((one) => one.block === block) ?? {};
    expect(about).toBeTruthy();
    const item = help(page)
      .locator('dl > div')
      .filter({ has: page.getByText(block, { exact: true }) });
    await expect(item).toContainText(about ?? '');
    await expect(item.getByRole('listitem')).toHaveText(
      answers.map(({ answer, meaning }) => `${answer} ${meaning}`),
    );
    if (after) await expect(item).toContainText(after);
    await item.scrollIntoViewIfNeeded();
    await expect(item).toBeInViewport({ ratio: 1 });
  }
  expect(await textSmallerThan(page, 15)).toEqual([]);

  // Nothing moved, and it changed nothing.
  expect(await places()).toEqual(before);
  await close(page).click();
  await expect(help(page)).toHaveCount(0);
  await expect(button(page)).toBeFocused();
  expect(await places()).toEqual(before);
  expect(await stored(page)).toEqual(saved);
});

test('by keyboard, it opens, scrolls and closes, and the focus goes there and back', async ({
  page,
}) => {
  await open(page, ADDRESS);
  await button(page).focus();
  await page.keyboard.press('Enter');
  // Where a screen reader starts to read, with the heading as its name.
  await expect(help(page)).toBeFocused();
  await expect(help(page).getByRole('heading', { name: 'What the blocks do' })).toBeVisible();
  const scrolled = () => help(page).evaluate((element) => element.scrollTop);
  await page.keyboard.press('End');
  await expect.poll(scrolled).toBeGreaterThan(100);
  await expect(close(page)).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Tab');
  await expect(close(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(help(page)).toHaveCount(0);
  await expect(button(page)).toBeFocused();
  await page.keyboard.press('Space');
  await expect(help(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(help(page)).toHaveCount(0);
  await expect(button(page)).toBeFocused();
});

test('a player can go on building with it open', async ({ page }) => {
  const leaks = watchLeaks(page, [ADDRESS]);
  await open(page, ADDRESS);
  await button(page).tap();
  await expect(help(page)).toBeVisible();
  await drag(page, 'move', { x: 330, y: 640 });
  await expect(problems(page)).toBeVisible();
  // Both have room.
  const [above, below] = [await boxOf(help(page)), await boxOf(problems(page))];
  expect(above.height).toBeGreaterThan(200);
  expect(above.bottom).toBeLessThanOrEqual(below.y);
  // The block can be under it.
  await problems(page).getByRole('button', { name: 'Show block' }).click();
  await expect(help(page)).toHaveCount(0);
  await expect(workspace(page).locator('.move.blocklySelected')).toBeInViewport();
  await problems(page).getByRole('button', { name: 'Delete block' }).click();
  await expect(problems(page)).toHaveCount(0);
  await expectText(page, text('hunter'));
  expect(leaks).toEqual([]);
});

test('on a phone, it opens below the blocks, where it can be read', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, ADDRESS);
  await button(page).tap();
  await expect(help(page)).toBeFocused();
  await expect(help(page).getByRole('heading', { name: 'What the blocks do' })).toBeInViewport();
  await expect(close(page)).toBeInViewport({ ratio: 1 });
  expect((await boxOf(help(page))).right).toBeLessThanOrEqual(390);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await close(page).tap();
  await expect(help(page)).toHaveCount(0);
});

test.describe('without a touch screen, where the palette is narrower', () => {
  test.use({ hasTouch: false });

  test('with it open, a block that the keyboard goes to comes out from under it', async ({
    page,
  }) => {
    await open(page, ADDRESS);
    await button(page).click();
    /** Whether nothing is over the left and right ends of the first line of the “if”. */
    const ends = () =>
      workspace(page)
        .locator('.if.blocklyDraggable > .blocklyPath')
        .first()
        .evaluate((path) => {
          const { left, right, top } = path.getBoundingClientRect();
          return [left + 6, right - 6].map((x) => {
            const seen = document.elementFromPoint(x, top + 24);
            return seen?.closest('.blocklyDraggable') === path.parentElement;
          });
        });
    await drawnAll(page);
    expect(await ends()).toEqual([true, false]);
    await workspace(page).locator('.shoot > .blocklyPath').first().click();
    await page.keyboard.press('ArrowUp');
    await expect(workspace(page).locator('.if.blocklySelected')).toHaveCount(1);
    await expect.poll(ends).toEqual([true, true]);
  });
});
