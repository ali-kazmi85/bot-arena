import { botNameSchema } from '@bot-arena/contracts';
import { describe, expect, it } from 'vitest';
import { pick, randomFrom, times } from '../../../../packages/script/test/helpers.ts';
import { fileName, freeName, isNameTaken, MAX_NAME_LENGTH, nameProblem } from './names.ts';

const odd = [
  ...['a', 'Z', '7', ' ', '.', '-', '/', '\\', ':', '*', '?', '"', '<', '>', '|', '%', '~', '$'],
  ...['\0', '\n', '\r', '\t', '\u007f', '\u0085', '\u00a0', '\u200b', '\u200d', '\u202e', '\ufeff'],
  ...['\u2028', '\ud83e', '\udd16', '🤖', 'é', 'e\u0301', 'ß', 'İ', '名', 'م', 'CON', 'nul', '..'],
];
const oddNames = () => {
  const random = randomFrom(16);
  return times(5000, () => times(random(50), () => pick(random, odd)).join(''));
};

describe('a name the player types', () => {
  it.each([
    'Hunter',
    '  Hunter 2 ',
    'x',
    '🤖',
    '名前',
    '<b>bold</b>',
    '../../etc',
    '!',
    'a'.repeat(40),
  ])('can be %j', (name) => {
    expect(nameProblem(name)).toBeNull();
  });

  it.each([
    ['', 'Type a name'],
    ['   ', 'Type a name'],
    ['\u200b\u200d', 'Type a name'],
    ['a'.repeat(41), 'at most 40 characters, but this one has 41.'],
    ['🤖'.repeat(41), 'this one has 41.'],
    ['a\nb', 'can’t be used'],
    ['a\u0000b', 'can’t be used'],
    ['a\u2028b', 'can’t be used'],
    ['a\ud83eb', 'can’t be used'],
  ])('can’t be %j', (name, problem) => {
    expect(nameProblem(name)).toContain(problem);
  });

  it('has a problem exactly when the contract refuses it', () => {
    for (const name of oddNames()) {
      expect(nameProblem(name) === null, JSON.stringify(name)).toBe(
        botNameSchema.safeParse(name.trim()).success,
      );
    }
  });
});

describe('a free name', () => {
  it.each([
    [[], 'Hunter'],
    [['Sentry'], 'Hunter'],
    [['Hunter'], 'Hunter 2'],
    [['hunter', 'Hunter 3'], 'Hunter 2'],
    [['Hunter 2', 'Hunter', 'HUNTER 3'], 'Hunter 4'],
  ])('next to %j is %s', (taken, free) => {
    expect(freeName('Hunter', taken)).toBe(free);
  });

  it('is valid and not taken, whatever the name', () => {
    for (const name of oddNames().map((typed) => typed.trim())) {
      if (nameProblem(name) !== null) continue;
      const taken: string[] = [];
      for (let copy = 0; copy < 11; copy += 1) {
        const free = freeName(name, taken);
        expect(isNameTaken(free, taken)).toBe(false);
        expect(nameProblem(free), JSON.stringify(free)).toBeNull();
        taken.push(free);
      }
      expect(taken[0]).toBe(name);
    }
  });
});

describe('a file name', () => {
  it.each([
    ['Hunter', 'Hunter.txt'],
    ['Hunter, second try', 'Hunter, second try.txt'],
    ['../../etc/passwd', '-..-etc-passwd.txt'],
    ['C:\\Windows\\x', 'C--Windows-x.txt'],
    ['a<b>c:d"e|f?g*h', 'a-b-c-d-e-f-g-h.txt'],
    ['.hidden', 'hidden.txt'],
    ['ends with dots...', 'ends with dots.txt'],
    ['...', 'script.txt'],
    ['', 'script.txt'],
    ['\u202egnp.exe', 'gnp.exe.txt'],
    ['CON', '_CON.txt'],
    ['con.old', '_con.old.txt'],
    ['Aux ', '_Aux.txt'],
    ['nul .x', '_nul .x.txt'],
    ['LPT1', '_LPT1.txt'],
    ['com¹', '_com¹.txt'],
    ['CONIN$', '_CONIN$.txt'],
    ['Console', 'Console.txt'],
    ['com10', 'com10.txt'],
    ['名前 🤖', '名前 🤖.txt'],
  ])('for %j is %s', (name, file) => {
    expect(fileName(name)).toBe(file);
  });

  it('is safe on every system, whatever the name', () => {
    for (const name of [...oddNames(), 'x'.repeat(10_000), '🤖'.repeat(100)]) {
      const file = fileName(name);
      const label = `${JSON.stringify(name)} gave ${JSON.stringify(file)}`;
      expect(file, label).toMatch(/^[^\s.][^<>:"/\\|?*\p{C}]*\.txt$|^[^\s.]\.txt$/u);
      expect(file.slice(0, -4), label).not.toMatch(/[\s.]$/u);
      expect(file, label).not.toMatch(/^(con|nul)\s*\./i);
      expect(new TextEncoder().encode(file).length, label).toBeLessThan(255);
      expect(Array.from(file).length).toBeLessThanOrEqual(MAX_NAME_LENGTH + 5);
    }
  });
});
