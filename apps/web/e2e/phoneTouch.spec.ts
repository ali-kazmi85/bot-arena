// A finger in a browser that tells the page of a move after 8 pixels, as on Android. On a computer
// that is about 15, and on a Mac nothing can change it, so there the page's own events stand in for
// those. It's a file of its own, since only this test needs another browser.
import { expect } from '@playwright/test';
import { boxOf } from './page.ts';
import { arena, button, everyEffect, expectTurn, show, test } from './replayPage.ts';

test.use({ hasTouch: true, launchOptions: { args: ['--touch-slop-distance=8'] } });

type Way = readonly (readonly [across: number, down: number])[];
const FAR = [25, 45, 65, 85];
const STEPS = Array.from({ length: 20 }, (_, index) => index + 1);
const SIDEWAYS: readonly Way[] = [
  [9, ...FAR].map((far) => [far, 0]),
  [...STEPS, ...FAR].map((far) => [-far, 0]),
  // With the least that can be across by then.
  [[5.8, 5.7], ...FAR.map((far) => [far, far / 2] as const)],
];
const UPWARDS: readonly Way[] = [
  [9, ...FAR].map((far) => [0, -far]),
  // A finger is seldom quite still before it sets off.
  [[3, 0], [4, -2], [4, -9], ...FAR.map((far) => [4, -far] as const)],
];

test('on a phone, a quick turn of the camera leaves the next tap alone, and a swipe scrolls', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await show(page, everyEffect);
  await page.getByRole('group', { name: 'Camera' }).getByRole('button', { name: 'Orbit' }).tap();
  const client = await page.context().newCDPSession(page);
  /** Each move that the page heard of, and how far the finger was from its start. */
  const heard = await page.evaluateHandle(() => {
    const moves: { far: number; isKept: boolean }[] = [];
    let from = { x: 0, y: 0 };
    window.addEventListener('touchstart', ({ touches: [finger] }) => {
      if (finger) from = { x: finger.clientX, y: finger.clientY };
    });
    window.addEventListener('touchmove', ({ touches: [finger], defaultPrevented }) => {
      if (!finger) return;
      const far = Math.hypot(finger.clientX - from.x, finger.clientY - from.y);
      moves.push({ far, isKept: defaultPrevented });
    });
    return moves;
  });
  const drag = async (way: Way) => {
    await heard.evaluate((moves) => moves.splice(0));
    const { x, y, width, height } = await boxOf(arena(page));
    const send = (type: 'touchStart' | 'touchMove', [across, down]: Way[number]) =>
      client.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: [{ x: x + width / 2 + across, y: y + height / 2 + down }],
      });
    await send('touchStart', [0, 0]);
    for (const at of way) await send('touchMove', at);
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  /** The same, with events that only the page knows of. Whether it kept each move from there on. */
  const pretend = (way: Way) =>
    arena(page).evaluate((target, moves) => {
      const send = (type: string, [across, down]: readonly [number, number]) => {
        const [clientX, clientY] = [150 + across, 300 + down];
        const finger = new Touch({ identifier: 1, target, clientX, clientY });
        const how = { touches: [finger], bubbles: true, cancelable: true };
        return !target.dispatchEvent(new TouchEvent(type, how));
      };
      send('touchstart', [0, 0]);
      return moves.map((at) => send('touchmove', at));
    }, way);
  /** Whether the page kept each move. The first has to be as early as on a phone. */
  const kept = async () => {
    const moves = await heard.jsonValue();
    expect(moves[0]?.far).toBeGreaterThan(7.9);
    if (process.platform !== 'darwin') expect(moves[0]?.far).toBeLessThan(10);
    return [...new Set(moves.map(({ isKept }) => isKept))];
  };

  for (const way of SIDEWAYS) {
    const early = way.filter(([across, down]) => Math.hypot(across, down) > 8);
    expect(new Set(await pretend(early))).toEqual(new Set([true]));
  }
  for (const way of UPWARDS) expect(new Set(await pretend(way))).toEqual(new Set([false]));

  const next = button(page, 'Step forward');
  await next.scrollIntoViewIfNeeded();
  const place = await boxOf(next);
  for (const [index, way] of SIDEWAYS.entries()) {
    await drag(way);
    // Nothing comes between the drag and the tap. Only a Mac never loses that.
    await page.touchscreen.tap(place.x + place.width / 2, place.y + place.height / 2);
    await expectTurn(page, index + 1, everyEffect.log.turns.length);
    expect(await kept()).toEqual([true]);
  }
  const top = () => page.evaluate(() => document.documentElement.scrollTop);
  for (const way of UPWARDS) {
    // Not while the page still scrolls from the last one.
    let last = -1;
    await expect.poll(async () => last === (last = await top())).toBe(true);
    await page.evaluate(() => {
      scrollTo(0, 0);
    });
    await drag(way);
    expect(await kept()).toEqual([false]);
    await expect.poll(top).toBeGreaterThan(40);
  }
});
