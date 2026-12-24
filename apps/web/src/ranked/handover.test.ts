import { afterEach, expect, it } from 'vitest';
import { handover, ignoreHeldEnter, isEcho, placeOf } from './handover.ts';

afterEach(() => {
  handover.openedAt = null;
});

/** A click, with how many there were in a row. With the keyboard, there are none and no place. */
const click = (detail: number, clientX = 0, clientY = 0) =>
  ({ detail, clientX, clientY }) as Parameters<typeof isEcho>[0];

it('knows the second click of two from a new one', () => {
  expect([0, 1, 2, 3].map((detail) => isEcho(click(detail, 5, 5)))).toEqual([
    false,
    false,
    true,
    true,
  ]);
});

it('takes the first click where the screen was opened for the same one, and no other', () => {
  for (const [x, y, expected] of [
    [100, 200, true],
    [110, 210, true],
    [100, 230, false],
    [130, 200, false],
  ] as const) {
    handover.openedAt = placeOf(click(1, 100, 200));
    // The keyboard is never where the pointer was.
    expect(isEcho(click(0))).toBe(false);
    expect(isEcho(click(1, x, y)), `${x}, ${y}`).toBe(expected);
    expect(isEcho(click(1, 100, 200))).toBe(false);
  }
  handover.openedAt = placeOf(click(0));
  expect(isEcho(click(1, 0, 0))).toBe(false);
});

it('stops only a repeated Enter', () => {
  const isStopped = (repeat: boolean, key: string) => {
    let stopped = false;
    const event = { repeat, key, preventDefault: () => (stopped = true) };
    ignoreHeldEnter(event as unknown as Parameters<typeof ignoreHeldEnter>[0]);
    return stopped;
  };
  expect([isStopped(true, 'Enter'), isStopped(false, 'Enter'), isStopped(true, 'a')]).toEqual([
    true,
    false,
    false,
  ]);
});
