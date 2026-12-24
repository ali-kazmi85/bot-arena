import { seedSchema } from '@bot-arena/contracts';
import { describe, expect, it } from 'vitest';
import { randomSeed, readSeed } from './seed.ts';

describe('a seed that a player types', () => {
  it.each([
    ['8f3a2c', '8f3a2c'],
    ['000000', '000000'],
    ['ffffff', 'ffffff'],
    ['123456', '123456'],
    // These can only mean one seed.
    ['8F3A2C', '8f3a2c'],
    [' 8f3a2c', '8f3a2c'],
    ['\t8f3A2c\u00a0\r\n', '8f3a2c'],
  ])('is read: %j', (typed, seed) => {
    expect(readSeed(typed)).toEqual({ seed });
  });

  const empty = 'Type a seed, or press New start to play from a new one.';
  const wrong = (what: string) =>
    `A seed has only the digits 0 to 9 and the letters a to f, not ${what}.`;
  const length = (count: number) =>
    `A seed has exactly 6 digits or letters, but this one has ${count}.`;
  it.each([
    ['', empty],
    [' \t\n', empty],
    ['8f3a2', length(5)],
    ['8f3a2c0', length(7)],
    ['0', length(1)],
    ['a'.repeat(100_000), length(100_000)],
    ['8f3a2g', wrong('“g”')],
    ['8f3a2G', wrong('“G”')],
    ['0x3a2c', wrong('“x”')],
    ['#8f3a2c', wrong('“#”')],
    ['-8f3a2', wrong('“-”')],
    ['8.3a2c', wrong('“.”')],
    ['1e+005', wrong('“+”')],
    ['8f3 a2c', wrong('spaces')],
    ['8f3\n2c', wrong('hidden characters')],
    ['8f3a\u200b2c', wrong('hidden characters')],
    ['8f3a2c\0', wrong('hidden characters')],
    // Digits and letters that only look right.
    ['８f3a2c', wrong('“８”')],
    ['8f3а2c', wrong('“а”')],
    ['٠٠٠٠٠٠', wrong('“٠”')],
    ['8f3a2🤖', wrong('“🤖”')],
    ['8f3a2\ud83e', wrong('hidden characters')],
    ['seed 8f3a2c', wrong('“s”')],
    ['<b>8f3a2c</b>', wrong('“<”')],
    ['__proto__', wrong('“_”')],
  ])('is refused, with the reason: %.40j', (typed, problem) => {
    expect(readSeed(typed)).toEqual({ problem });
  });
});

it('random seeds are valid, and use every digit in every place', () => {
  const seeds = Array.from({ length: 2000 }, randomSeed);
  expect(seeds.filter((seed) => !seedSchema.safeParse(seed).success)).toEqual([]);
  for (let place = 0; place < 6; place += 1) {
    expect(new Set(seeds.map((seed) => seed[place])).size).toBe(16);
  }
  expect(new Set(seeds).size).toBeGreaterThan(1900);
});
