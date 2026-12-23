import { describe, expect, it } from 'vitest';
import { MAX_TEXT_BYTES, formatProgram, parseScript } from '../src/index.ts';
import {
  brief,
  errorsIn,
  fix,
  hunter,
  layOut,
  offsetOf,
  pick,
  randomFrom,
  randomProgram,
  textAt,
  times,
  warningsIn,
  wordsOf,
} from './helpers.ts';

const useHash = 'Comments start with “#”, not “//”.';

/** Applies every suggestion, last one first so that the places before it stay right. */
const fixAll = (script: string) => parseScript(script).errors.toReversed().reduce(fix, script);

describe('a “//” comment is one error, at the “//”', () => {
  it.each<[script: string, place: string]>([
    // In the middle of a statement, which goes on after the comment.
    ['loop // forever\n{\n  move\n}', '1:6'],
    ['turn // left or right\nleft', '1:6'],
    ['if // is anyone there\nscan is enemy { shoot }', '1:4'],
    ['if scan // look\nis enemy { shoot }', '1:9'],
    ['if scan is // enemy or wall\nenemy { shoot }', '1:12'],
    ['if scan is enemy // shoot if close\n{\n  shoot\n}', '1:18'],
    ['loop 5 // move loop five times\n{\n  move\n}', '1:8'],
    ['if scan is wall { } else // if not\nif radar is left { }', '1:26'],
    ['if scan is wall { } else // otherwise\n{ move }', '1:26'],
    ['if scan is wall { } // or\nelse { move }', '1:21'],
    // Around statements and braces.
    ['// go\nmove', '1:1'],
    ['move // go', '1:6'],
    ['loop { // } else {\n  move\n}', '1:8'],
    ['loop {\n  move\n// }\n}', '3:1'],
    ['loop { move } // { done', '1:15'],
    // With no space around it.
    ['shoot//now', '1:6'],
    ['//shoot', '1:1'],
    ['loop{//forever\nmove}//done', '1:6'],
    ['loop//5\n{ }', '1:5'],
    // What is in it.
    ['move //', '1:6'],
    ['move ///// go', '1:6'],
    ['move // go // left // mvoe', '1:6'],
    ['move // go # left', '1:6'],
    ['move // é 🤖 \0 */ /*', '1:6'],
    // Where its line ends.
    ['loop // forever\r\n{ }\r\n', '1:6'],
    ['loop // forever\r{ }', '1:6'],
    ['loop // forever\u2028 { ]\n{ }', '1:6'],
  ])('%j', (script, place) => {
    const { program, errors } = parseScript(script);
    const all = script.startsWith('loop{//') ? [place, '2:6'] : [place];
    expect(errors.map(brief)).toEqual(all.map((start) => `${start} ${useHash}`));
    expect(errors.every((error) => textAt(script, error) === '//')).toBe(true);
    expect(program).toBeNull();
    expect(parseScript(fixAll(script)).program).not.toBeNull();
  });

  it('next to every word and brace of Hunter', () => {
    const expected = parseScript(hunter).program;
    for (const { 0: word, index } of hunter.matchAll(/[{}]|\w+/g)) {
      for (const at of [index, index + word.length]) {
        for (const comment of ['//', '// if } else { mvoe ', ' //left']) {
          for (const lineEnd of ['\n', '\r\n', '\r']) {
            const script = hunter.slice(0, at) + comment + lineEnd + hunter.slice(at);
            const { errors } = parseScript(script);
            expect(errors, script).toHaveLength(1);
            expect(errors[0]).toMatchObject({ message: useHash, suggestion: '#' });
            expect(errors[0] && offsetOf(script, errors[0].start)).toBe(at + comment.indexOf('/'));
            expect(parseScript(fix(script, errors[0])).program).toEqual(expected);
          }
        }
      }
    }
  });
});

describe('several “//” comments', () => {
  it('give an error each', () => {
    expect(errorsIn('// one\n// two\nmove')).toEqual([`1:1 ${useHash}`, `2:1 ${useHash}`]);
    expect(errorsIn('if // one\nscan is // two\nwall { }')).toEqual([
      `1:4 ${useHash}`,
      `2:9 ${useHash}`,
    ]);
  });

  it('are listed in order with other mistakes, and do not hide them', () => {
    expect(errorsIn('mvoe // go\nloop x // y\n{ }\n// jump\nturn lfet')).toEqual([
      '1:1 “mvoe” isn’t a command. Did you mean “move”?',
      `1:6 ${useHash}`,
      '2:6 “x” isn’t a loop count. Use a whole number from 1 to 99, or no number to repeat forever.',
      `2:8 ${useHash}`,
      `4:1 ${useHash}`,
      '5:6 “lfet” isn’t a direction. Did you mean “left”?',
    ]);
  });

  it('count towards the 20 errors that are listed, which are the first in the text', () => {
    const { errors } = parseScript(`mvoe\n${'// go\n'.repeat(30)}mvoe`);
    expect(errors.map(({ start }) => start.line)).toEqual(times(20, (index) => index + 1));
    expect(errors[0]?.suggestion).toBe('move');
  });
});

/** Text with `mark` as the start of each of its comments. */
type Marked = (mark: string) => string;

it('leaves the rest of any script to be read as if the comment started with “#”', () => {
  const random = randomFrom(61);
  const words =
    'move shoot turn left if else loop 5 scan radar is wall { } { } mvoe esle x / /*'.split(' ');
  const insides = ['', ' go', 'left', ' } else {', ' mvoe // {', '/ é 🤖', ' # {', '*'];
  let withMistakes = 0;
  for (let i = 0; i < 5000; i += 1) {
    const pieces = times(1 + random(14), (): Marked => {
      const picked = pick(random, words);
      // A “/” just before the comment would move its start.
      const word = picked + (picked === '/' ? ' ' : pick(random, ['', ' ']));
      if (random(4) > 0) return () => `${word} `;
      const rest = pick(random, insides) + pick(random, ['\n', '\r\n', '\r']);
      return (mark) => word + mark + rest;
    });
    const write: Marked = (mark) => pieces.map((piece) => piece(mark)).join('');
    const script = write('//');
    const hashed = parseScript(write('#'));
    const { program, errors, warnings, nodes } = parseScript(script);
    const comments = errors.filter(({ message }) => message === useHash);
    const isComment = new Set(comments);
    const count = script.split(/\r\n?|\n/).filter((line) => line.includes('//')).length;
    expect(comments, script).toHaveLength(count);
    expect(
      errors.filter((error) => !isComment.has(error)),
      script,
    ).toEqual(hashed.errors);
    expect({ warnings, nodes }).toEqual({ warnings: hashed.warnings, nodes: hashed.nodes });
    expect(program === null).toBe(count > 0 || hashed.errors.length > 0);
    withMistakes += count > 0 && hashed.errors.length > 0 ? 1 : 0;
  }
  expect(withMistakes).toBeGreaterThan(1000);
});

it('finds every “//” comment in a generated script, and nothing else', () => {
  const random = randomFrom(62);
  let checked = 0;
  for (let i = 0; i < 1000; i += 1) {
    const { body } = randomProgram(random, 4);
    const script = layOut(wordsOf(body), random).replaceAll('#', () => (random(2) ? '//' : '#'));
    const places = [...script.matchAll(/\/\//g)].map(({ index }) => index);
    const { errors, nodes, bytes } = parseScript(script);
    if (nodes === null || nodes > 500 || bytes > MAX_TEXT_BYTES) continue;
    expect(
      errors.map(({ start }) => offsetOf(script, start)),
      script,
    ).toEqual(places.slice(0, 20));
    expect(errors.every(({ message }) => message === useHash)).toBe(true);
    checked += places.length > 0 ? 1 : 0;
  }
  expect(checked).toBeGreaterThan(400);
});

describe('slashes that do not start a “//” comment', () => {
  it('are ignored in a “#” comment', () => {
    const script = '# // go\nmove # see http://x.y // left\n#//\nloop { }#//';
    const { program, errors } = parseScript(script);
    expect(errors).toEqual([]);
    expect(program && formatProgram(program).text).toBe('move\nloop {\n}');
  });

  it.each([
    ['move / shoot', '1:6 “/” isn’t a command.'],
    ['move/shoot', '1:1 “move/shoot” isn’t a command.'],
    ['turn / /', '1:6 “/” isn’t a direction.'],
    ['/* go */', '1:1 “/*” isn’t a command.'],
    ['move /', '1:6 “/” isn’t a command.'],
    ['/\n/', '1:1 “/” isn’t a command.'],
  ])('are wrong words in %j', (script, error) => {
    expect(errorsIn(script)[0]).toContain(error);
    expect(errorsIn(script).join()).not.toContain(useHash);
  });
});

describe('“//” comments next to the limits', () => {
  it('count towards the size', () => {
    const full = `// ${'x'.repeat(MAX_TEXT_BYTES - 3)}`;
    expect(errorsIn(full)).toEqual([`1:1 ${useHash}`]);
    expect(errorsIn(`${full}x`)).toEqual([expect.stringContaining('at most 10 KB')]);
  });

  it('do not count as nodes', () => {
    expect(errorsIn(`${'move\n'.repeat(500)}// move`)).toEqual([`501:1 ${useHash}`]);
    expect(errorsIn(`${'move\n'.repeat(500)}// go\nmove`)).toEqual([
      `501:1 ${useHash}`,
      '502:1 A script can have at most 500 nodes, but this one has 501.',
    ]);
  });

  it('do not hide the node limit when 20 errors are listed', () => {
    const errors = errorsIn('move // go\n'.repeat(501));
    expect(errors).toHaveLength(21);
    expect(errors.at(-1)).toContain('at most 500 nodes');
  });

  it('do not count as levels', () => {
    const nest = (levels: number) => `${'loop {\n'.repeat(levels)}// loop {\n${'}'.repeat(levels)}`;
    expect(errorsIn(nest(10))).toEqual([`11:1 ${useHash}`]);
    expect(errorsIn(nest(11))).toEqual([
      '11:1 A script can be at most 10 levels deep, but this one has 11.',
      `12:1 ${useHash}`,
    ]);
  });
});

it('still warns about code that never runs after a “//” comment', () => {
  expect(warningsIn('loop { } // forever\nmove')).toEqual([
    '2:1 This never runs, because the loop above repeats forever.',
  ]);
});
