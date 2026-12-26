// Every control around the arena, by mouse, by keyboard and by finger.
import { expect, type Locator, type Page } from '@playwright/test';
import { boxOf, layoutProblems, textSmallerThan } from './page.ts';
import {
  arena,
  button,
  everyEffect,
  expectTurn,
  goTo,
  show,
  test,
  timeline,
} from './replayPage.ts';

const LAST = everyEffect.log.turns.length;
const help = (page: Page) => button(page, 'Keyboard help');
const keys = (page: Page) => page.locator('dl[aria-label=Keyboard]');
const camera = (page: Page, name: string) =>
  page.getByRole('group', { name: 'Camera' }).getByRole('button', { name, exact: true });
const sensors = (page: Page) => page.getByRole('checkbox', { name: 'Show sensors' });
const steady = (page: Page) => page.getByRole('checkbox', { name: 'Steady speed' });
const speed = (page: Page) => page.getByRole('combobox', { name: 'Speed' });
const sound = (page: Page) => page.getByRole('switch', { name: 'Sound' });
const turned = (page: Page) =>
  page.evaluate(() => window.replay.arena.read().drawn?.camera.turn ?? NaN);

/** Presses Tab until this has the focus, as somebody without a mouse has to. */
async function tabTo(page: Page, wanted: Locator) {
  for (let count = 0; count < 60; count += 1) {
    await page.keyboard.press('Tab');
    if (await wanted.evaluate((element) => element === document.activeElement)) return;
  }
  throw new Error('Tab never gets there.');
}

test('every control works with the mouse', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await show(page, everyEffect);
  await button(page, 'Step forward').click();
  await expectTurn(page, 1, LAST);
  await button(page, 'Step back').click();
  await expectTurn(page, 0, LAST);
  await button(page, 'Play').click();
  await button(page, 'Pause').click();
  await page.getByRole('list', { name: 'Key moments' }).getByRole('button').last().click();
  await expectTurn(page, LAST, LAST);
  const { x, y, height, width } = await boxOf(timeline(page));
  await page.mouse.click(x + width / 2, y + height / 2);
  expect(Number(await timeline(page).inputValue())).toBeGreaterThan(0);
  expect(Number(await timeline(page).inputValue())).toBeLessThan(LAST);
  await speed(page).selectOption('4x');
  await expect(speed(page)).toHaveValue('4');
  await steady(page).click();
  await expect(steady(page)).not.toBeChecked();
  await sensors(page).click();
  await expect(sensors(page)).not.toBeChecked();
  await sound(page).click();
  await expect(sound(page)).toHaveAttribute('aria-checked', 'true');
  for (const name of ['Orbit', 'Follow you', 'Overhead']) {
    await camera(page, name).click();
    await expect(camera(page, name)).toHaveAttribute('aria-pressed', 'true');
  }
  await button(page, '2D grid').click();
  await expect(arena(page).locator('canvas')).toHaveCount(0);
  await button(page, '3D arena').click();
  await expect(arena(page).locator('canvas')).toHaveCount(1);
});

test('every control has a name, and works with Tab, Space and Enter alone', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await show(page, everyEffect);
  const controls = page.locator('main').locator('button, input, select, a');
  expect(await controls.count()).toBeGreaterThan(15);
  for (const control of await controls.all()) await expect(control).toHaveAccessibleName(/\S/);

  await tabTo(page, sensors(page));
  await page.keyboard.press('Space');
  await expect(sensors(page)).not.toBeChecked();
  await tabTo(page, camera(page, 'Orbit'));
  await page.keyboard.press('Enter');
  await expect(camera(page, 'Orbit')).toHaveAttribute('aria-pressed', 'true');
  await tabTo(page, sound(page));
  await page.keyboard.press('Space');
  await expect(sound(page)).toHaveAttribute('aria-checked', 'true');
  await tabTo(page, help(page));
  await tabTo(page, page.getByRole('list', { name: 'Key moments' }).getByRole('button').first());
  await page.keyboard.press('Enter');
  await expectTurn(page, 1, LAST);
  await tabTo(page, timeline(page));
  await page.keyboard.press('ArrowRight');
  await expectTurn(page, 2, LAST);
  await tabTo(page, button(page, 'Step back'));
  await page.keyboard.press('Enter');
  await expectTurn(page, 1, LAST);
  await tabTo(page, button(page, 'Play'));
  await page.keyboard.press('Enter');
  await expect(button(page, 'Pause')).toBeFocused();
  await page.keyboard.press('Enter');
  // Playing has begun turn 2.
  await tabTo(page, button(page, 'Step forward'));
  await page.keyboard.press('Enter');
  await expectTurn(page, 3, LAST);
  await tabTo(page, speed(page));
  await page.keyboard.press('2');
  await expect(speed(page)).toHaveValue('2');
  await tabTo(page, steady(page));
  await page.keyboard.press('Space');
  await expect(steady(page)).not.toBeChecked();
  // Round again, to the switch between the views.
  await tabTo(page, button(page, '2D grid'));
  await page.keyboard.press('Enter');
  await expect(arena(page).locator('canvas')).toHaveCount(0);
});

test('the keyboard help is found with Tab, opened with a key and closed with Escape', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await show(page, everyEffect);
  await camera(page, 'Orbit').click();
  await page.keyboard.press('Shift+ArrowRight');
  const angle = await turned(page);
  await expect(keys(page)).toHaveCount(0);
  await tabTo(page, help(page));
  for (const key of ['Enter', 'Space']) {
    await expect(help(page)).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press(key);
    await expect(help(page)).toHaveAttribute('aria-expanded', 'true');
    // Which a screen reader finds from the button.
    const id = await help(page).getAttribute('aria-controls');
    expect(await keys(page).getAttribute('id')).toBe(id);
    for (const words of ['Space', 'Play or pause', 'Step back or forward', 'Home, End']) {
      await expect(keys(page)).toContainText(words);
    }
    await expect(keys(page)).toContainText('Turn the camera');
    // It moves nothing, and fits in the window with all of its text in view.
    expect(await textSmallerThan(page, 15)).toEqual([]);
    const { x, y, right, bottom } = await boxOf(keys(page));
    expect(x >= 0 && y >= 0 && right <= 1280 && bottom <= 800).toBe(true);
    // The first Escape is for the help, and leaves the focus and the camera alone.
    await page.keyboard.press('Escape');
    await expect(keys(page)).toHaveCount(0);
    await expect(help(page)).toBeFocused();
    await expect(camera(page, 'Orbit')).toHaveAttribute('aria-pressed', 'true');
    expect(await turned(page)).toBe(angle);
  }
  await page.keyboard.press('Escape');
  await expect(camera(page, 'Overhead')).toHaveAttribute('aria-pressed', 'true');

  // The keys that it tells of work while it's open.
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowRight');
  await expectTurn(page, 1, LAST);
  await expect(keys(page)).toBeVisible();
  // A press anywhere else closes it, and does what it's for.
  await button(page, 'Step forward').click();
  await expectTurn(page, 2, LAST);
  await expect(keys(page)).toHaveCount(0);
  await help(page).click();
  await expect(keys(page)).toBeVisible();
  await help(page).click();
  await expect(keys(page)).toHaveCount(0);
});

test('the keyboard help moves nothing and fits on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await show(page, everyEffect);
  const places = () => Promise.all([arena(page), timeline(page), help(page)].map(boxOf));
  await camera(page, 'Orbit').click();
  await help(page).scrollIntoViewIfNeeded();
  const before = await places();
  await help(page).click();
  const { x, right, y } = await boxOf(keys(page));
  expect(x >= 0 && right <= 390 && y >= 0).toBe(true);
  expect(await places()).toEqual(before);
  await help(page).click();
  await page.evaluate(() => {
    scrollTo(0, 0);
  });
  expect(await layoutProblems(page)).toEqual([]);
});

test('all of the keyboard help is in view in a small window', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await show(page, everyEffect);
  await camera(page, 'Orbit').click();
  await sound(page).click();
  await help(page).scrollIntoViewIfNeeded();
  await help(page).click();
  const { x, y, right, bottom } = await boxOf(keys(page));
  expect(x >= 0 && y >= 0 && right <= 320 && bottom <= 640).toBe(true);
});

test.describe('with a finger', () => {
  test.use({ hasTouch: true });

  test('a quick drag of the camera or the timeline never swallows the next tap', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await show(page, everyEffect);
    await camera(page, 'Orbit').tap();
    const touch = await page.context().newCDPSession(page);
    const swipe = async (from: { x: number; y: number }, across: number, down: number) => {
      const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', part: number) =>
        touch.send('Input.dispatchTouchEvent', {
          type,
          touchPoints:
            type === 'touchEnd' ? [] : [{ x: from.x + across * part, y: from.y + down * part }],
        });
      // As fast as they can be sent, and let go while it's moving.
      await send('touchStart', 0);
      for (const part of [0.25, 0.5, 0.75, 1]) await send('touchMove', part);
      await send('touchEnd', 1);
    };
    const middleOf = async (locator: Locator) => {
      const { x, y, width, height } = await boxOf(locator);
      return { x: x + width / 2, y: y + height / 2 };
    };
    const tap = async (locator: Locator) => {
      const { x, y } = await middleOf(locator);
      await page.touchscreen.tap(x, y);
    };
    for (let round = 0; round < 5; round += 1) {
      // Everything is in the window already, so that nothing but the drag could scroll the page.
      await button(page, 'Step forward').scrollIntoViewIfNeeded();
      const before = await turned(page);
      await swipe(await middleOf(arena(page)), round % 2 ? 90 : -90, 0);
      await tap(button(page, 'Step forward'));
      expect(await turned(page)).not.toBe(before);
      await expectTurn(page, 1, LAST);
      await swipe(await middleOf(timeline(page)), round % 2 ? 60 : -60, 0);
      await tap(button(page, 'Play'));
      await expect(button(page, 'Pause')).toBeVisible();
      await tap(button(page, 'Pause'));
      await goTo(page, 0);
    }
  });
});
