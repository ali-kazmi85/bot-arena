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

/** Waits until the page no longer scrolls or zooms from the last time that a finger lifted. */
async function untilStill(page: Page) {
  let last = '';
  const isStill = async () => {
    const now = await page.evaluate(() =>
      [scrollY, visualViewport?.scale, visualViewport?.pageTop, visualViewport?.pageLeft].join(),
    );
    const isSame = now === last;
    last = now;
    return isSame;
  };
  await expect.poll(isStill, { intervals: [250] }).toBe(true);
}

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

  test('only a sideways drag of the camera is kept from the browser', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await show(page, everyEffect);
    const client = await page.context().newCDPSession(page);
    /** For each move of a finger until now, whether the page kept it. Only a Mac never needs that. */
    const kept = await page.evaluateHandle(() => {
      const moves: boolean[] = [];
      window.addEventListener('touchmove', (event) => moves.push(event.defaultPrevented));
      return moves;
    });
    const top = () => page.evaluate(() => document.documentElement.scrollTop);
    type Way = readonly (readonly [across: number, down: number])[];
    /** Fingers on the middle of something, all going the same way from there. */
    const drag = async (on: Locator, way: Way, fingers = 1) => {
      await untilStill(page);
      await on.scrollIntoViewIfNeeded();
      await kept.evaluate((moves) => moves.splice(0));
      const { x, y, width, height } = await boxOf(on);
      const send = (type: 'touchStart' | 'touchMove', [across, down]: Way[number]) =>
        client.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: Array.from({ length: fingers }, (_, id) => ({
            ...{ x: x + width / 2 + across + 40 * id, y: y + height / 2 + down, id },
          })),
        });
      const before = await top();
      await send('touchStart', [0, 0]);
      for (const at of way) await send('touchMove', at);
      await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      return { kept: [...new Set(await kept.jsonValue())], before };
    };
    const across: Way = [20, 40, 60, 80].map((far) => [far, 0]);
    const down: Way = [20, 40, 60, 80].map((far) => [0, -far]);
    // Only orbit is dragged.
    expect((await drag(arena(page), across)).kept).toEqual([false]);
    await camera(page, 'Orbit').tap();
    for (const way of [
      across,
      across.map(([far]) => [-far, far / 2] as const),
      // It stays the camera's, also if it goes on up or down.
      [...across, [80, 60], [80, 120]] as const,
    ]) {
      const angle = await turned(page);
      expect((await drag(arena(page), way)).kept).toEqual([true]);
      expect(await turned(page)).not.toBe(angle);
    }
    for (const way of [down, down.map(([, far]) => [far / 2, far] as const)]) {
      await page.evaluate(() => {
        scrollTo(0, 0);
      });
      const { kept: moves, before } = await drag(arena(page), way);
      expect(moves).toEqual([false]);
      await expect.poll(top).toBeGreaterThan(before + 30);
    }
    expect((await drag(arena(page), across, 2)).kept).toEqual([false]);
    // The browser's own slider needs its moves, or it wouldn't follow the finger.
    const start = Number(await timeline(page).inputValue());
    expect((await drag(timeline(page), across)).kept).toEqual([false]);
    expect(Number(await timeline(page).inputValue())).toBeGreaterThan(start + 2);
    await camera(page, 'Follow you').tap();
    expect((await drag(arena(page), across)).kept).toEqual([false]);
  });

  for (const lead of [0, 60]) {
    const name = lead ? 'in the middle of a sideways drag' : 'from the start';
    test(`two fingers zoom the page with one of them beside the arena, ${name}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await show(page, everyEffect);
      await camera(page, 'Orbit').tap();
      const next = button(page, 'Step forward');
      await next.scrollIntoViewIfNeeded();
      const client = await page.context().newCDPSession(page);
      const kept = await page.evaluateHandle(() => {
        const moves: boolean[] = [];
        window.addEventListener('touchmove', (event) => moves.push(event.defaultPrevented));
        return moves;
      });
      const keptNow = async () => {
        const moves = await kept.evaluate((all) => all.splice(0));
        return [...new Set(moves)];
      };
      const scale = () => page.evaluate(() => visualViewport?.scale ?? 0);
      const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...at: [number, number][]) =>
        client.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: at.map(([x, y], id) => ({ x, y, id })),
        });
      const { bottom } = await boxOf(arena(page));
      const [inside, beside] = [bottom - 50, bottom + 25];
      const x = 180 - lead;

      await send('touchStart', [180, inside]);
      for (let far = 20; far <= lead; far += 20) await send('touchMove', [180 - far, inside]);
      expect(await keptNow()).toEqual(lead ? [true] : []);
      await send('touchStart', [x, inside], [220, beside]);
      for (const far of [20, 40, 60, 80, 100]) {
        await send('touchMove', [x - far, inside], [220 + far, beside]);
      }
      expect(await keptNow()).toEqual([false]);
      await expect.poll(scale).toBeGreaterThan(1.2);
      await send('touchEnd');
      await untilStill(page);
      // The browser tells of the pinch's last moves only now.
      expect(await keptNow()).not.toContain(true);

      // The next drag and the tap after it are as ever.
      await client.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
      await expect.poll(scale).toBe(1);
      await next.scrollIntoViewIfNeeded();
      await untilStill(page);
      const { x: left, y, width, height } = await boxOf(next);
      const { bottom: edge } = await boxOf(arena(page));
      const angle = await turned(page);
      await send('touchStart', [180, edge - 50]);
      for (const far of [20, 40, 60, 80]) await send('touchMove', [180 + far, edge - 50]);
      await send('touchEnd');
      await page.touchscreen.tap(left + width / 2, y + height / 2);
      await expectTurn(page, 1, LAST);
      expect(await keptNow()).toEqual([true]);
      expect(await turned(page)).not.toBe(angle);
    });
  }
});
