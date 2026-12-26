// The cameras of the 3D arena. Where they look from is read from the scene that three.js draws.
import { expect, type Page } from '@playwright/test';
import { at, testLog } from '../src/replay/testMatch.ts';
import { boxOf, colorsAt, distance, layoutProblems, textSmallerThan } from './page.ts';
import {
  arena,
  arenaNames,
  button,
  everyEffect,
  expectTurn,
  fight,
  goTo,
  names,
  show,
  test,
} from './replayPage.ts';

const switchOf = (page: Page) => page.getByRole('group', { name: 'Camera' });
const cameraButton = (page: Page, name: string) =>
  switchOf(page).getByRole('button', { name, exact: true });
const canvas = (page: Page) => arena(page).locator('canvas');
/** What the keyboard does by now. It's behind a button, which this presses with the mouse. */
async function keysNow(page: Page) {
  await button(page, 'Keyboard help').click();
  const text = await page.locator('dl[aria-label=Keyboard]').innerText();
  await button(page, 'Keyboard help').click();
  return text.replaceAll(/\s+/g, ' ');
}
const speed = (page: Page) => page.getByRole('combobox', { name: 'Speed' });
const read = (page: Page) => page.evaluate(() => window.replay.arena.read());
async function drawn(page: Page) {
  const { drawn: last } = await read(page);
  if (!last) throw new Error('Nothing was drawn.');
  return last;
}
const angleOf = async (page: Page) => {
  const { turn, tilt } = (await drawn(page)).camera;
  return [turn, tilt];
};
const OVERHEAD = [45, 39];

/** Checks that one camera is chosen, and no other. */
async function expectCamera(page: Page, chosen: string) {
  const pressed = switchOf(page).locator('[aria-pressed=true]');
  await expect(pressed).toHaveCount(1);
  await expect(pressed).toHaveText(chosen);
}
/** Plays for this long with few frames, since drawing is slow without a graphics card. */
async function play(page: Page, ms: number) {
  // The first frame only starts the clock, and a frame never counts for more than 100 ms.
  await page.clock.fastForward(16);
  for (let left = ms; left > 0; left -= 90) await page.clock.fastForward(Math.min(left, 90));
}
async function press(page: Page, key: string, times: number) {
  for (let time = 0; time < times; time += 1) await page.keyboard.press(key);
}
/** Drags with the mouse from the middle of the arena, in two steps. */
async function drag(page: Page, across: number, down: number) {
  const { x, y, width, height } = await boxOf(arena(page));
  const [fromX, fromY] = [x + width / 2, y + height / 2];
  await page.mouse.move(fromX, fromY);
  await page.mouse.down();
  await page.mouse.move(fromX + across / 2, fromY + down / 2);
  await page.mouse.move(fromX + across, fromY + down);
}

const you = { cast: { names, you: 'A' as const } };

test('a camera is chosen by mouse or keyboard, and Escape goes back to overhead from any state', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1000, height: 700 });
  await show(page, { log: fight.log, ...you });
  const last = fight.log.turns.length;
  await expectCamera(page, 'Overhead');
  expect(await keysNow(page)).not.toContain('Escape');

  await cameraButton(page, 'Orbit').click();
  await expectCamera(page, 'Orbit');
  expect(await keysNow(page)).toContain(
    'Shift + arrows Turn the camera Escape Go back to the overhead camera',
  );
  // Playback has its keys as before, also right after the click.
  await page.keyboard.press('End');
  await expectTurn(page, last);
  await page.keyboard.press('ArrowLeft');
  await expectTurn(page, last - 1);
  await page.keyboard.press('Home');
  await expectTurn(page, 0);
  await page.keyboard.press('ArrowRight');
  await expectTurn(page, 1);
  expect(await angleOf(page)).toEqual(OVERHEAD);
  // And the camera has its own, which leave the replay and the timeline alone.
  await page.getByRole('slider', { name: 'Turn' }).focus();
  await press(page, 'Shift+ArrowRight', 2);
  await press(page, 'Shift+ArrowUp', 2);
  expect(await angleOf(page)).toEqual([60, 54]);
  await expectTurn(page, 1);
  await page.keyboard.press('Space');
  await expect(button(page, 'Pause')).toBeVisible();
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('Escape');
  await expectCamera(page, 'Overhead');
  expect(await angleOf(page)).toEqual(OVERHEAD);
  await expect(button(page, 'Pause')).toBeVisible();
  await cameraButton(page, 'Overhead').focus();
  await page.keyboard.press('Shift+ArrowLeft');
  expect(await angleOf(page)).toEqual(OVERHEAD);

  // With the keyboard only, from one camera to the next. Space on the chosen one plays or pauses.
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  await expectCamera(page, 'Follow you');
  await expect(button(page, 'Pause')).toBeVisible();
  await page.keyboard.press('Space');
  await expect(button(page, 'Play')).toBeVisible();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  await expectCamera(page, 'Orbit');
  // From the closed speed list too, which has the other keys to itself.
  await speed(page).focus();
  await page.keyboard.press('Escape');
  await expectCamera(page, 'Overhead');
  await cameraButton(page, 'Follow you').click();
  const keys = await keysNow(page);
  expect(keys).toContain('Escape Go back to the overhead camera');
  expect(keys).not.toContain('Shift');
  await cameraButton(page, 'Overhead').click();
  await expectCamera(page, 'Overhead');
});

test('every arena opens on the overhead camera, and only 3D has cameras', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 700 });
  const choose = async () => {
    await cameraButton(page, 'Orbit').click();
    await press(page, 'Shift+ArrowLeft', 3);
    expect(await angleOf(page)).toEqual([23, 39]);
  };
  const expectFresh = async () => {
    await expectCamera(page, 'Overhead');
    expect(await angleOf(page)).toEqual(OVERHEAD);
  };
  await show(page, everyEffect);
  await goTo(page, 1);
  const { state, effects } = await drawn(page);
  await choose();
  expect((await drawn(page)).state).toEqual(state);

  await button(page, '2D grid').click();
  await expect(canvas(page)).toHaveCount(0);
  await expect(switchOf(page)).toHaveCount(0);
  expect(await keysNow(page)).not.toContain('Escape');
  await button(page, '3D arena').click();
  await expectFresh();
  expect(await drawn(page)).toMatchObject({ state, effects });

  await choose();
  await canvas(page).evaluate((element: HTMLCanvasElement) => {
    element.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
  });
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(switchOf(page)).toHaveCount(0);
  await button(page, '3D arena').click();
  await expectFresh();

  await cameraButton(page, 'Follow you').click();
  // Without a bot of their own, a viewer follows the first one.
  await show(page, { log: everyEffect.log });
  await expect(cameraButton(page, 'Follow Hunter')).toBeVisible();
  await expectFresh();
});

test.describe('orbit', () => {
  test.use({ hasTouch: true });

  test('turns with the mouse and a finger, stays over the floor, and lets the page scroll', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 700, height: 600 });
    await show(page, { log: fight.log, ...you });
    await arena(page).scrollIntoViewIfNeeded();
    // Overhead can't be moved.
    await drag(page, 100, 50);
    await page.mouse.up();
    expect(await angleOf(page)).toEqual(OVERHEAD);

    await cameraButton(page, 'Orbit').click();
    await drag(page, 100, 50);
    // 0.8 radians to the left, and 0.4 up.
    expect(await angleOf(page)).toEqual([-1, 62]);
    // On and on, out of the arena and the window.
    await page.mouse.move(-300, 2000);
    const [, highest] = await angleOf(page);
    expect(highest).toBe(75);
    await page.mouse.move(900, -3000);
    expect((await angleOf(page))[1]).toBe(39);
    await page.mouse.up();
    const left = await drawn(page);
    await page.mouse.move(300, 300);
    expect(await drawn(page)).toEqual(left);
    // Only the main button turns it.
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(200, 200);
    await page.mouse.up({ button: 'right' });
    expect(await drawn(page)).toEqual(left);

    // All around, as low and as high as it goes, the arena is in view.
    for (const way of ['Shift+ArrowUp', 'Shift+ArrowDown']) {
      await press(page, way, 8);
      for (let step = 0; step < 8; step += 1) {
        await press(page, 'Shift+ArrowRight', 3);
        const { tilt, reach } = (await drawn(page)).camera;
        expect(tilt).toBe(way === 'Shift+ArrowUp' ? 75 : 39);
        expect(reach).toBeLessThan(1);
      }
    }

    // The wheel scrolls the page, and so does a finger that starts up. Sideways, it turns the camera.
    const before = await angleOf(page);
    await page.evaluate(() => {
      scrollTo(0, 0);
    });
    const { x, y, width, height } = await boxOf(arena(page));
    const [middleX, middleY] = [x + width / 2, Math.min(y + height / 2, 560)];
    await page.mouse.move(middleX, middleY);
    await page.mouse.wheel(0, 150);
    const scrolled = () => page.evaluate(() => scrollY);
    await expect.poll(scrolled).toBe(150);
    const touch = await page.context().newCDPSession(page);
    const swipe = async (across: number, down: number) => {
      const point = (part: number) => [{ x: middleX + across * part, y: 300 + down * part }];
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(0) });
      for (const part of [0.2, 0.4, 0.6, 0.8, 1]) {
        await touch.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: point(part),
        });
      }
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    expect(await angleOf(page)).toEqual(before);
    await swipe(-100, 0);
    const turned = await angleOf(page);
    expect(turned[0]).not.toBe(before[0]);
    expect(await scrolled()).toBe(150);
    await swipe(0, -100);
    await expect.poll(scrolled).toBeGreaterThan(200);
    expect(await angleOf(page)).toEqual(turned);
  });

  test('changes nothing but the view, also at 4x in the middle of a turn', async ({ page }) => {
    await page.setViewportSize({ width: 700, height: 600 });
    await show(page, everyEffect);
    // After a change, only the new way to draw may be left.
    await page.getByLabel('Show sensors').uncheck();
    await speed(page).selectOption('4x');
    await cameraButton(page, 'Orbit').click();
    await page.keyboard.press('Space');
    await play(page, 100);
    const { state, effects } = await drawn(page);
    const { draws } = await read(page);
    await drag(page, 50, 30);
    // Time stands still here, so only the camera moved.
    const turned = await drawn(page);
    expect(turned.camera.turn).toBe(22);
    expect(turned.state).toEqual(state);
    expect(turned.effects).toMatchObject({ shots: effects.shots, hits: effects.hits });
    expect((await read(page)).draws).toBe(draws + 2);
    await play(page, 200);
    await expectTurn(page, 2, 5);
    await page.mouse.move(100, 400);
    await cameraButton(page, 'Follow you').focus();
    await page.keyboard.press('Enter');
    await page.mouse.move(300, 300);
    expect(await angleOf(page)).toEqual(OVERHEAD);
    await page.mouse.up();
    await expectTurn(page, 2, 5);
    await expect(button(page, 'Pause')).toBeVisible();
    await play(page, 700);
    await expect(button(page, 'Play')).toBeVisible();
    expect((await drawn(page)).state).toEqual(everyEffect.log.turns.at(-1)?.state);
  });

  test('the two sides of a bot that can be seen have different colors from any corner', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 950 });
    await show(page, { log: testLog({ A: at(1, 1), B: at(8, 9) }, everyTurnIdle(1)), ...you });
    await cameraButton(page, 'Orbit').click();
    await expect(arenaNames(page)).toHaveCount(2);
    const tokens = await page.evaluate(() =>
      ['opponent-left', 'opponent-right'].map((name) => {
        const probe = document.createElement('i');
        probe.style.color = `var(--color-${name})`;
        document.body.append(probe);
        const { color } = getComputedStyle(probe);
        probe.remove();
        return color;
      }),
    );
    for (const corner of [-45, -135]) {
      await press(page, 'Shift+ArrowLeft', 12);
      expect(await angleOf(page)).toEqual([corner, 39]);
      const box = await boxOf(canvas(page));
      const [a, b] = (await drawn(page)).bots.map(({ screen: { x, y } }) => ({
        x: box.x + ((x + 1) / 2) * box.width,
        y: box.y + ((1 - y) / 2) * box.height,
      }));
      if (!a || !b) throw new Error('The bots weren’t drawn.');
      // They are 7 cells apart to the east and 8 to the south.
      const cell = Math.hypot(b.x - a.x, (b.y - a.y) / (50 / 80)) / Math.hypot(7, 8);
      const colors = await colorsAt(page, [
        [b.x - 0.24 * cell, b.y - 0.16 * cell],
        [b.x + 0.24 * cell, b.y - 0.16 * cell],
      ]);
      colors.forEach((color, index) => {
        expect(distance(color, tokens[index] ?? ''), `${color} at ${corner}°`).toBeLessThan(4);
      });
    }
  });
});

function everyTurnIdle(turns: number) {
  return Array.from({ length: turns }, () => ({
    events: [{ type: 'idle' as const, bot: 'A' as const, reason: 'script-ended' as const }],
  }));
}

const moved = (x: number, y: number) => [{ type: 'move' as const, bot: 'A' as const, x, y }];
/** Bot A goes a few steps in the middle, jumps to the corners, and is destroyed. */
const walk = testLog(
  { A: at(5, 5, 'south'), B: at(11, 0) },
  [
    { events: moved(5, 6), A: at(5, 6, 'south') },
    { events: moved(5, 7), A: at(5, 7, 'south') },
    { events: [{ type: 'move-failed', bot: 'A', reason: 'wall' }] },
    { events: moved(0, 0), A: at(0, 0), B: at(11, 11) },
    { events: moved(11, 0), A: at(11, 0) },
    { events: moved(0, 11), A: at(0, 11) },
    { events: moved(11, 11), A: at(11, 11), B: at(10, 11) },
    {
      events: [
        { type: 'shot', bot: 'B', x: 11, y: 11 },
        { type: 'hit', bot: 'A', health: 0 },
      ],
      A: at(11, 11, 'north', 0),
      B: at(10, 11, 'east'),
    },
  ],
  { winner: 'B', reason: 'destroyed' },
);

test('follow stays with the player’s bot in every state, and glides while it plays', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1000, height: 700 });
  await show(page, { log: walk, ...you });
  await cameraButton(page, 'Follow you').click();
  const screen = async () => {
    const [bot] = (await drawn(page)).bots;
    if (!bot) throw new Error('The bot wasn’t drawn.');
    return bot.screen;
  };
  const settled = [];
  for (let turn = 0; turn <= 8; turn += 1) {
    await goTo(page, turn);
    settled.push(await drawn(page));
    const { x, y } = await screen();
    const isInMiddle = turn < 4;
    // The middle of its body is in the middle, or as near as the edge of the arena allows.
    expect(Math.max(Math.abs(x), Math.abs(y)), `turn ${turn}`).toBeLessThan(
      isInMiddle ? 0.12 : 0.9,
    );
    await expect(arenaNames(page).first()).toBeVisible();
    // The other bot is far away until the end, and its name doesn't float at the edge.
    if (isInMiddle || turn === 7) {
      await expect(arenaNames(page).last()).toBeVisible({ visible: turn === 7 });
    }
  }
  expect(settled.map(({ state }) => state)).toEqual([
    walk.initialState,
    ...walk.turns.map(({ state }) => state),
  ]);
  expect((await drawn(page)).state.bots[0]?.health).toBe(0);
  const { draws } = await read(page);
  await page.clock.runFor(3000);
  expect((await read(page)).draws).toBe(draws);

  // As it plays, the bot is never more than a third of a cell from the middle.
  await goTo(page, 0);
  const middle = await screen();
  const height = (await boxOf(arena(page))).height / 2;
  for (const chosen of ['1x', '4x']) {
    await speed(page).selectOption(chosen);
    await goTo(page, 0);
    await page.keyboard.press('Space');
    await page.clock.fastForward(16);
    let far = 0;
    for (let frame = 0; frame < 10; frame += 1) {
      await page.clock.fastForward(chosen === '1x' ? 80 : 32);
      const { y } = await screen();
      far = Math.max(far, Math.abs(y - middle.y) * height);
    }
    // It leans a little, and a cell is about 40 pixels.
    expect(far).toBeGreaterThan(1);
    expect(far).toBeLessThan(12);
    await page.keyboard.press('Space');
  }

  // A pause, a step or a jump leaves it exactly where it belongs, from the middle of a turn too.
  for (const [key, turn] of [
    ['Space', 2],
    ['ArrowRight', 3],
    ['ArrowLeft', 1],
    ['End', 8],
  ] as const) {
    await goTo(page, 1);
    await page.keyboard.press('Space');
    await play(page, 80);
    expect(await drawn(page)).not.toEqual(settled[2]);
    await page.keyboard.press(key);
    expect(await drawn(page), key).toEqual(settled[turn]);
  }
});

test('with reduced motion, follow cuts from turn to turn and nothing glides', async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 600 });
  await show(page, { log: walk, ...you });
  await cameraButton(page, 'Follow you').click();
  await goTo(page, 1);
  const settled = await drawn(page);
  await goTo(page, 0);
  await page.keyboard.press('Space');
  await play(page, 400);
  expect(await drawn(page)).not.toEqual(settled);
  // The setting is changed in the middle of the turn.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(() => drawn(page)).toEqual(settled);
  const { draws } = await read(page);
  await page.clock.runFor(300);
  expect((await read(page)).draws).toBe(draws);
  await page.clock.runFor(200);
  await expectTurn(page, 2, 8);
  expect((await read(page)).draws).toBe(draws + 1);

  // Each change of camera is one cut, with no frame after it.
  await page.keyboard.press('Space');
  for (const name of ['Orbit', 'Overhead', 'Follow you']) {
    await cameraButton(page, name).click();
    const seen = await drawn(page);
    const { draws: once } = await read(page);
    await page.clock.runFor(1000);
    expect((await read(page)).draws).toBe(once);
    expect(await drawn(page)).toEqual(seen);
  }
});

const longNames = { A: 'W'.repeat(40), B: 'A bot whose name is as long as allowed..' };
for (const [width, height] of [
  [1440, 950],
  [1280, 720],
  [360, 740],
] as const) {
  test(`the cameras fit at ${width}x${height}, and leave the arena its place`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    // The site's header isn't made for phones yet.
    if (width < 500) await page.addStyleTag({ content: 'header { display: none !important }' });
    // The arena has at least the room that it had before there were cameras.
    await show(page, { log: walk, ...you });
    const room = { 1440: 570, 1280: 401, 360: 388 }[width];
    expect((await boxOf(arena(page))).height).toBeGreaterThanOrEqual(room);

    await show(page, { log: walk, cast: { names: longNames } });
    const controls = button(page, 'Play');
    const place = await boxOf(controls);
    for (const [index, turn] of [0, 4, 5, 7].entries()) {
      for (const name of [/^Overhead/, /^Follow/, /^Orbit/]) {
        await switchOf(page).getByRole('button', { name }).click();
        await goTo(page, turn);
        if (name.test('Orbit')) await press(page, 'Shift+ArrowLeft', 3 * index);
        await page.evaluate(() => {
          scrollTo(0, 0);
        });
        const shown = `${String(name)} on turn ${turn}`;
        expect(await layoutProblems(page), shown).toEqual([]);
        expect(await textSmallerThan(page, 15)).toEqual([]);
        if (width < 1280) continue;
        expect(await boxOf(controls), shown).toEqual(place);
        expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(height);
      }
    }
  });
}
