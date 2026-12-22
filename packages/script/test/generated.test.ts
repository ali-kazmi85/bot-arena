import { Buffer } from 'node:buffer';
import { performance } from 'node:perf_hooks';
import { measureProgram, programSchema } from '@bot-arena/contracts';
import type { Statement } from '@bot-arena/contracts';
import { describe, expect, it } from 'vitest';
import { parseScript } from '../src/index.ts';
import type { ParseResult, Point } from '../src/index.ts';
import {
  designScript,
  layOut,
  offsetOf,
  pick,
  randomFrom,
  randomProgram,
  textAt,
  times,
  wordsOf,
} from './helpers.ts';
import type { Random } from './helpers.ts';

describe('scripts generated from ASTs', () => {
  it('parse to the same AST, IDs included, in any layout', () => {
    const random = randomFrom(9);
    let checked = 0;
    for (let i = 0; i < 2000; i += 1) {
      const program = randomProgram(random, 5, 5);
      const script = layOut(wordsOf(program.body), random);
      const { nodes, levels } = measureProgram(program);
      const result = parseScript(script);
      if (nodes > 500 || result.bytes > 10_240) {
        expect(result.program).toBeNull();
        continue;
      }
      expect(result.errors, script).toEqual([]);
      expect(result.program).toEqual(program);
      expect(programSchema.safeParse(result.program).success).toBe(true);
      expect(result.nodes).toBe(nodes);
      expect(result.positions.size).toBe(nodes);
      expect(levels).toBeLessThanOrEqual(5);
      checked += 1;
    }
    expect(checked).toBeGreaterThan(1500);
  });

  it('give every node the position of its own text', () => {
    const random = randomFrom(22);
    const words = (text: string) => text.replace(/#[^\r\n]*/g, ' ').match(/[{}]|[^\s{}]+/g);
    for (let i = 0; i < 500; i += 1) {
      const program = randomProgram(random, 3);
      const script = layOut(wordsOf(program.body), random);
      const { positions } = parseScript(script);
      const at = (id: number) => {
        const range = positions.get(id);
        return range && words(textAt(script, range));
      };
      const visit = (statements: Statement[]) => {
        for (const statement of statements) {
          expect(at(statement.id), script).toEqual(wordsOf([statement]));
          if (statement.type === 'loop') visit(statement.body);
          if (statement.type !== 'if') continue;
          for (const { condition, body } of statement.branches) {
            expect(at(condition.id)).toEqual([condition.sensor, 'is', condition.value]);
            visit(body);
          }
          visit(statement.else ?? []);
        }
      };
      visit(program.body);
    }
  });

  it.each([
    '',
    ' \r\n\t',
    '# only a comment',
    'loop{}',
    'if scan is wall{}else{}',
    'loop\n5\n{\n}',
  ])('include %j', (script) => {
    const { program, errors } = parseScript(script);
    expect(errors).toEqual([]);
    expect(programSchema.safeParse(program).success).toBe(true);
  });

  it('tell an empty else from no else', () => {
    const [without, empty] = ['if scan is wall{}', 'if scan is wall{}else{}'].map(
      (script) => parseScript(script).program?.body[0],
    );
    expect(without).toMatchObject({ else: null });
    expect(empty).toMatchObject({ else: [] });
  });
});

/** What has to be true of every result, whatever the text. */
function checkResult(script: string, result: ParseResult): void {
  const { program, positions, errors, warnings, nodes, bytes } = result;
  expect(bytes).toBe(Buffer.byteLength(script));
  expect(program === null).toBe(errors.length > 0);
  if (program) {
    expect(programSchema.safeParse(program).success).toBe(true);
    expect(measureProgram(program).nodes).toBe(nodes);
  }
  expect(positions.size).toBe(program ? nodes : 0);
  // 20, and one for each of the node and level limits.
  expect(errors.length).toBeLessThanOrEqual(22);
  expect(warnings.length).toBeLessThanOrEqual(20);
  const offset = (point: Point) => offsetOf(script, point);
  for (const problems of [errors, warnings]) {
    const starts = problems.map(({ start }) => offset(start));
    expect(starts).toEqual(starts.toSorted((a, b) => a - b));
    for (const { start, end, message } of problems) {
      expect(offset(start)).toBeGreaterThanOrEqual(0);
      expect(offset(end)).toBeLessThanOrEqual(script.length);
      expect(offset(start)).toBeLessThanOrEqual(offset(end));
      expect(message).not.toMatch(/undefined|null|NaN|\[object/);
      expect(message.length).toBeLessThan(260);
    }
  }
}

const VOCABULARY =
  'move shoot turn left right if else loop scan radar is enemy wall energy empty ahead behind { } { }'.split(
    ' ',
  );
const ODD_WORDS = [
  'mvoe',
  'esle',
  'elif',
  'loop5',
  '0',
  '5',
  '99',
  '100',
  '-1',
  '//',
  '==',
  'é',
  '🤖',
];
const ODD_WORDS_2 = [
  '__proto__',
  'constructor',
  'toString',
  '\u0130f',
  '\ud83e',
  '\0',
  '"',
  '`${1}`',
];
const SPACES = [' ', '  ', '\n', '\r\n', '\r', '\t', '\u00a0', '\u2028', '# x\n', '#', ''];

/** Ways to make text that is random, or nearly a script. */
const generators: Record<string, (random: Random) => string> = {
  'any UTF-16 code units': (random) =>
    String.fromCharCode(...times(random(300), () => random(65_536))),
  'ASCII, with control characters': (random) =>
    String.fromCharCode(...times(random(300), () => random(128))),
  'words and braces in any order': (random) =>
    times(random(120), () => pick(random, VOCABULARY) + pick(random, SPACES)).join(''),
  'words, wrong words and braces': (random) =>
    times(random(120), () => {
      const words = pick(random, [VOCABULARY, VOCABULARY, ODD_WORDS, ODD_WORDS_2]);
      return pick(random, words) + pick(random, SPACES);
    }).join(''),
  'scripts with pieces cut, copied and replaced': (random) => {
    let script = random(3) ? layOut(wordsOf(randomProgram(random, 4).body), random) : designScript;
    for (let edits = 1 + random(4); edits > 0; edits -= 1) {
      const start = random(script.length + 1);
      const end = Math.min(script.length, start + random(12));
      const piece = pick(random, [
        '',
        script.slice(start, end).repeat(2),
        '{',
        '}',
        '\r',
        '🤖',
        'x',
      ]);
      script = script.slice(0, start) + piece + script.slice(end);
    }
    return script;
  },
  'scripts that stop part of the way': (random) => {
    const script = layOut(wordsOf(randomProgram(random, 4).body), random);
    return script.slice(0, random(script.length + 1));
  },
};

describe('any text', () => {
  it.each(Object.entries(generators))('%s', (_, generate) => {
    const random = randomFrom(2026);
    for (let i = 0; i < 1500; i += 1) {
      const script = generate(random);
      try {
        checkResult(script, parseScript(script));
      } catch (error) {
        throw new Error(`Failed on ${JSON.stringify(script)}`, { cause: error });
      }
    }
  });

  // Each repeats to fill the 10 KB, which is where slow or recursive parsing would show.
  it.each([
    'loop{',
    'loop{}',
    'if scan is wall{',
    'if scan is wall{}else{',
    'if scan is wall{}else ',
    'else if ',
    '{',
    '}',
    'else{',
    'if ',
    'turn ',
    'mvoe ',
    'loop5{',
    'elif{',
    'x',
    '!',
    '!a',
    '/',
    '// ',
    '#',
    '\r',
    '\r\n',
    '\t',
    '\u00a0',
    '9',
    '🤖',
    'é ',
  ])('10 KB of %j is quick, even with little stack left', (piece) => {
    const size = Buffer.byteLength(piece);
    const script = piece.repeat(Math.floor(10_240 / size));
    /** Uses up the stack, then parses from as deep as there's still room for a small parser. */
    const deep = (left: number): ParseResult => (left > 0 ? deep(left - 1) : parseScript(script));
    const started = performance.now();
    const result = deep(5000);
    expect(performance.now() - started).toBeLessThan(1000);
    checkResult(script, result);
  });
});
