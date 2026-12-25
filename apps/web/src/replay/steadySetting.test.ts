import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const KEY = 'bot-arena:steady-speed';
const data = new Map<string, string>();
let isStill = false;

/** The setting as a new page load has it. */
async function open() {
  vi.resetModules();
  return (await import('./steadySetting.ts')).steadySetting;
}

beforeEach(() => {
  data.clear();
  isStill = false;
  vi.stubGlobal('window', {
    matchMedia: () => ({ matches: isStill }),
    localStorage: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
    },
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

it('is off at first, or on for someone who wants less motion, and stores nothing', async () => {
  expect((await open()).choice).toBe(false);
  isStill = true;
  expect((await open()).choice).toBe(true);
  expect(data.size).toBe(0);
});

it('remembers the choice, whatever the system says', async () => {
  for (const choice of [true, false]) {
    for (const still of [true, false]) {
      isStill = still;
      (await open()).save(choice);
      expect((await open()).choice).toBe(choice);
    }
  }
});

it.each(['', ' ', '{', 'null', '1', '0', '"true"', '[true]', '{"isSteady":true}', 'é🤖', 'TRUE'])(
  'treats %j in storage as no choice',
  async (stored) => {
    data.set(KEY, stored);
    expect((await open()).choice).toBe(false);
    isStill = true;
    expect((await open()).choice).toBe(true);
  },
);
