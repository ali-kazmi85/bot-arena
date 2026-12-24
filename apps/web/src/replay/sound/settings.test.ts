import { expect, it } from 'vitest';
import { SoundSettings } from './settings.ts';

const KEY = 'bot-arena:sound';
const OFF = { isOn: false, volume: 70 };

/** A browser's storage, and a new page load each time it's opened. */
function browser(stored?: string) {
  const data = new Map(stored === undefined ? [] : [[KEY, stored]]);
  const state = { isBlocked: false, isFull: false };
  const open = () =>
    new SoundSettings(() => {
      if (state.isBlocked) throw new DOMException('Blocked', 'SecurityError');
      return {
        getItem: (key) => data.get(key) ?? null,
        setItem: (key, value) => {
          if (state.isFull) throw new DOMException('Full', 'QuotaExceededError');
          data.set(key, value);
        },
      };
    });
  return { data, state, open };
}

it('is off for a new player, and stores nothing until they choose', () => {
  const { data, open } = browser();
  expect(open().choice).toEqual(OFF);
  expect(data.size).toBe(0);
});

it('remembers the choice and the volume', () => {
  const { open } = browser();
  for (const choice of [
    { isOn: true, volume: 0 },
    { isOn: false, volume: 100 },
    { isOn: true, volume: 35 },
  ]) {
    open().save(choice);
    expect(open().choice).toEqual(choice);
  }
});

it.each(['isBlocked', 'isFull'] as const)('lasts until a reload if storage %s', (problem) => {
  const { state, open } = browser();
  state[problem] = true;
  const settings = open();
  expect(settings.choice).toEqual(OFF);
  settings.save({ isOn: true, volume: 20 });
  expect(settings.choice).toEqual({ isOn: true, volume: 20 });
  expect(open().choice).toEqual(OFF);
});

it.each([
  ...['', ' ', 'é🤖', '{', 'null', 'true', '1', '"on"', '[]', '{}', '{"isOn":true'],
  ...['{"isOn":true}', '{"volume":50}', '{"isOn":"true","volume":50}', '{"isOn":1,"volume":50}'],
  ...['-1', '101', '50.5', '1e999', '"50"', 'null', '[50]'].map(
    (v) => `{"isOn":true,"volume":${v}}`,
  ),
])('treats %j in storage as no choice', (stored) => {
  const { open, data } = browser(stored);
  const settings = open();
  expect(settings.choice).toEqual(OFF);
  // And the next choice is stored all the same.
  settings.save({ isOn: true, volume: 5 });
  expect(JSON.parse(data.get(KEY) ?? '')).toEqual({ isOn: true, volume: 5 });
});

it('reads a choice with something extra in it, as a later release could write', () => {
  const { open } = browser('{"volume":0,"isOn":true,"pack":"neon"}');
  expect(open().choice).toEqual({ isOn: true, volume: 0 });
});
