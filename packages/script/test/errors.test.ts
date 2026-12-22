import { describe, expect, it } from 'vitest';
import { parseScript } from '../src/index.ts';
import { brief, designScript, errorsIn, fix, hunter, textAt } from './helpers.ts';

describe('the script in 03-text-editor', () => {
  const { program, errors, warnings, nodes, bytes } = parseScript(designScript);

  it("reports exactly the design's error, with its fix", () => {
    expect(errors).toEqual([
      {
        start: { line: 7, column: 5 },
        end: { line: 7, column: 9 },
        message: '“mvoe” isn’t a command. Did you mean “move”?',
        suggestion: 'move',
      },
    ]);
    expect(program).toBeNull();
  });

  it("reports exactly the design's warning, marking the same word", () => {
    expect(warnings).toEqual([
      {
        start: { line: 18, column: 1 },
        end: { line: 18, column: 5 },
        message: 'This never runs, because the loop above repeats forever.',
        suggestion: null,
      },
    ]);
  });

  it("gives the design's counts", () => {
    expect(nodes).toBe(14);
    expect((bytes / 1024).toFixed(1)).toBe('0.3');
  });

  it('can run once the fix is applied', () => {
    const fixed = parseScript(fix(designScript, errors[0]));
    expect(fixed.errors).toEqual([]);
    expect(fixed.program).not.toBeNull();
    expect(fixed.nodes).toBe(15);
  });
});

const useCommand = 'Use “move”, “shoot”, “turn”, “if” or “loop”.';
const useCount = 'Use a whole number from 1 to 99, or no number to repeat forever.';
const useScan = 'Use “enemy”, “wall”, “energy” or “empty”.';
const needsIs = '“scan” needs “is” after it, as in “scan is enemy”.';
const needsCondition = '“if” needs a condition after it, as in “if scan is enemy”.';

/** Each script, then its only error, the text the error marks and the suggested replacement. */
const broken: [script: string, error: string, marked: string, suggestion: string | null][] = [
  // Commands
  ['jump', `1:1 “jump” isn’t a command. ${useCommand}`, 'jump', null],
  ['move\n\n  shot', '3:3 “shot” isn’t a command. Did you mean “shoot”?', 'shot', 'shoot'],
  ['Move', '1:1 “Move” isn’t a command. Did you mean “move”?', 'Move', 'move'],
  ['move();', '1:1 “move();” isn’t a command. Did you mean “move”?', 'move();', 'move'],
  ['move forward now', `1:6 “forward” isn’t a command. ${useCommand}`, 'forward', null],
  ['mvoe forward', '1:1 “mvoe” isn’t a command. Did you mean “move”?', 'mvoe', 'move'],
  ['left', '1:1 “left” isn’t a command. Did you mean “turn left”?', 'left', 'turn left'],
  [
    'turnright',
    '1:1 “turnright” isn’t a command. Did you mean “turn right”?',
    'turnright',
    'turn right',
  ],
  ['trun lfet', '1:1 “trun” isn’t a command. Did you mean “turn”?', 'trun', 'turn'],
  ['5', `1:1 “5” isn’t a command. ${useCommand}`, '5', null],
  ['is', '1:1 “is” isn’t a command. Did you mean “if”?', 'is', 'if'],
  ['# ok\n// go { if\nmove', '2:1 Comments start with “#”, not “//”.', '//', '#'],
  ['shoot //fire', '1:7 Comments start with “#”, not “//”.', '//', '#'],
  [
    'scan is enemy',
    '1:1 “scan” is a sensor, so it needs an “if” before it, as in “if scan is enemy”.',
    'scan',
    null,
  ],
  [
    'radar',
    '1:1 “radar” is a sensor, so it needs an “if” before it, as in “if radar is ahead”.',
    'radar',
    null,
  ],
  [
    'while scan is wall { move } else { shoot }',
    `1:1 “while” isn’t a command. ${useCommand}`,
    'while',
    null,
  ],
  // Directions
  ['turn', '1:5 “turn” needs “left” or “right” after it.', '', null],
  ['turn # left\n\n', '1:5 “turn” needs “left” or “right” after it.', '', null],
  ['turn\nmove', '1:5 “turn” needs “left” or “right” after it.', '', null],
  ['loop { turn }', '1:12 “turn” needs “left” or “right” after it.', '', null],
  ['turn around', '1:6 “around” isn’t a direction. Use “left” or “right”.', 'around', null],
  ['turn rihgt', '1:6 “rihgt” isn’t a direction. Did you mean “right”?', 'rihgt', 'right'],
  // Loops
  ['lop 5 { move }', '1:1 “lop” isn’t a command. Did you mean “loop”?', 'lop', 'loop'],
  ['loop5 { move }', '1:1 “loop5” isn’t a command. Did you mean “loop 5”?', 'loop5', 'loop 5'],
  ['loop0 { move }', `1:1 “loop0” isn’t a command. ${useCommand}`, 'loop0', null],
  ['loop 0 { move }', `1:6 “0” isn’t a loop count. ${useCount}`, '0', null],
  ['loop 100 { move }', `1:6 “100” isn’t a loop count. ${useCount}`, '100', null],
  ['loop -1 { move }', `1:6 “-1” isn’t a loop count. ${useCount}`, '-1', null],
  ['loop 2.5 { move }', `1:6 “2.5” isn’t a loop count. ${useCount}`, '2.5', null],
  ['loop forever { move }', `1:6 “forever” isn’t a loop count. ${useCount}`, 'forever', null],
  ['loop 007 { move }', '1:6 “007” isn’t a loop count. Did you mean “7”?', '007', '7'],
  ['loop ٣ { move }', `1:6 “٣” isn’t a loop count. ${useCount}`, '٣', null],
  [
    'loop 5 times { move }',
    '1:8 “times” can’t go here. “loop 5” needs a “{” after it.',
    'times',
    null,
  ],
  ['loop', '1:5 “loop” needs a “{” after it.', '', null],
  ['loop 5\n  move\n  shoot', '1:7 “loop 5” needs a “{” after it.', '', null],
  // Conditions
  ['if', `1:3 ${needsCondition}`, '', null],
  ['if { move }', `1:3 ${needsCondition}`, '', null],
  ['if enemy { shoot }', '1:4 “enemy” isn’t a sensor. Use “scan” or “radar”.', 'enemy', null],
  [
    'if (scan is enemy) { shoot }',
    '1:4 “(scan” isn’t a sensor. Did you mean “scan”?',
    '(scan',
    'scan',
  ],
  ['if scan { shoot }', `1:8 ${needsIs}`, '', null],
  ['if scan enemy { shoot }', `1:9 ${needsIs}`, 'enemy', 'is enemy'],
  ['if scan == enemy { shoot }', `1:9 “==” can’t go here. ${needsIs}`, '==', 'is'],
  ['if scan not enemy { shoot }', `1:9 “not” can’t go here. ${needsIs}`, 'not', null],
  [
    'if scan is { shoot }',
    '1:11 “scan is” needs “enemy”, “wall”, “energy” or “empty” after it.',
    '',
    null,
  ],
  [
    'if scan is enmy { shoot }',
    '1:12 “enmy” isn’t something “scan” can return. Did you mean “enemy”?',
    'enmy',
    'enemy',
  ],
  [
    'if scan is left { shoot }',
    `1:12 “left” isn’t something “scan” can return. ${useScan}`,
    'left',
    null,
  ],
  [
    'if radar is wall { shoot }',
    '1:13 “wall” isn’t something “radar” can return. Use “ahead”, “behind”, “left” or “right”.',
    'wall',
    null,
  ],
  [
    'if scan is wall and radar is left { move }',
    '1:17 “and” can’t go here. “scan is wall” needs a “{” after it.',
    'and',
    null,
  ],
  ['if scan is wall\n  move\nelse\n  shoot', '1:16 “scan is wall” needs a “{” after it.', '', null],
  // Else
  ['else { move }', '1:1 “else” needs an “if” block just before it.', 'else', null],
  [
    'if scan is wall { } move else { }',
    '1:26 “else” needs an “if” block just before it.',
    'else',
    null,
  ],
  [
    'if scan is wall { } else { } else { }',
    '1:30 An “if” can have only one “else”, and it comes last.',
    'else',
    null,
  ],
  [
    'if scan is wall { } else { } else if scan is enemy { }',
    '1:30 An “if” can have only one “else”, and it comes last.',
    'else',
    null,
  ],
  [
    'if scan is wall { } else scan is enemy { } else { }',
    '1:26 “scan” can’t go here. Did you mean “if scan”?',
    'scan',
    'if scan',
  ],
  [
    'if scan is wall { } else fi scan is enemy { }',
    '1:26 “fi” can’t go here. Did you mean “if”?',
    'fi',
    'if',
  ],
  [
    'if scan is wall { } else now { }',
    '1:26 “now” can’t go here. “else” needs “{” or “if” after it.',
    'now',
    null,
  ],
  ['if scan is wall { } else\nmove', '1:25 “else” needs “{” or “if” after it.', '', null],
  [
    'if scan is wall { } elif scan is enemy { }',
    '1:21 “elif” isn’t a command. Did you mean “else if”?',
    'elif',
    'else if',
  ],
  [
    'if scan is wall { } esle { }',
    '1:21 “esle” isn’t a command. Did you mean “else”?',
    'esle',
    'else',
  ],
  // Braces
  ['{ move }', '1:1 This “{” needs an “if” or “loop” before it.', '{', null],
  ['move }', '1:6 This “}” has no “{” to close.', '}', null],
  ['if scan is wall { } } else { }', '1:21 This “}” has no “{” to close.', '}', null],
  [
    'if scan is wall { move else { shoot }',
    '1:24 “else” needs a “}” before it, to close the block above.',
    'else',
    null,
  ],
  [
    'loop {\n  move\n\n',
    '1:6 This “{” is never closed. Add a “}” after its last command.',
    '{',
    null,
  ],
  [
    'loop {\n  if scan is wall {\n    move\n',
    '2:19 This “{” and 1 more before it are never closed. Each one needs a “}”.',
    '{',
    null,
  ],
];

describe('broken scripts', () => {
  it.each(broken)('%j', (script, error, marked, suggestion) => {
    const { program, errors, positions } = parseScript(script);
    expect(errors.map(brief)).toEqual([error]);
    expect(errors.map((problem) => textAt(script, problem))).toEqual([marked]);
    expect(errors[0]?.suggestion).toBe(suggestion);
    expect(program).toBeNull();
    expect(positions.size).toBe(0);
  });

  it.each(broken.filter(([script, , , suggestion]) => suggestion !== null && script.length > 0))(
    'the suggestion for %j removes that error',
    (script, error) => {
      expect(errorsIn(fix(script, parseScript(script).errors[0]))).not.toContain(error);
    },
  );
});

describe('several mistakes', () => {
  it('are each reported once, in order', () => {
    expect(errorsIn('mvoe\nloop 0 {\n  turn\n  if scan is lava { shoot }\n}\njump')).toEqual([
      '1:1 “mvoe” isn’t a command. Did you mean “move”?',
      `2:6 “0” isn’t a loop count. ${useCount}`,
      '3:7 “turn” needs “left” or “right” after it.',
      `4:14 “lava” isn’t something “scan” can return. ${useScan}`,
      `6:1 “jump” isn’t a command. ${useCommand}`,
    ]);
  });

  it('stop being listed after the first 20', () => {
    const { errors } = parseScript('jump\n'.repeat(500));
    expect(errors.map(({ start }) => start.line)).toEqual(
      Array.from({ length: 20 }, (_, i) => i + 1),
    );
  });
});

/** Every token of Hunter, with where it starts. */
const hunterTokens = [...hunter.matchAll(/[{}]|\w+/g)].map(({ 0: text, index }) => ({
  text,
  index,
}));

describe('one mistake anywhere in Hunter gives one error', () => {
  it('starts from a script without problems', () => {
    expect(hunterTokens).toHaveLength(51);
    expect(parseScript(hunter)).toMatchObject({ errors: [], warnings: [], nodes: 14 });
  });

  it('for a misspelled word, which the suggestion corrects', () => {
    for (const { text, index } of hunterTokens.filter((token) => /\w/.test(token.text))) {
      const typo = hunter.slice(0, index) + text + hunter.slice(index + text.length - 1);
      const { errors } = parseScript(typo);
      expect(errors.map((problem) => textAt(typo, problem))).toEqual([text + text.slice(-1)]);
      expect(fix(typo, errors[0])).toBe(hunter);
    }
  });

  it('for a missing or extra brace, without a false warning', () => {
    for (const { text, index } of hunterTokens) {
      const extra = [`${hunter.slice(0, index)}{ ${hunter.slice(index)}`];
      extra.push(`${hunter.slice(0, index)}} ${hunter.slice(index)}`);
      const scripts = /[{}]/.test(text)
        ? [hunter.slice(0, index) + hunter.slice(index + 1), ...extra]
        : extra;
      for (const script of scripts) {
        const { errors, warnings } = parseScript(`${script}\nmove`);
        expect(errors, script).toHaveLength(1);
        // The added “move” is the only code that never runs.
        const last = script.split('\n').length + 1;
        expect(
          warnings.filter(({ start }) => start.line !== last),
          script,
        ).toEqual([]);
      }
    }
  });

  it('for a missing word', () => {
    for (const { text, index } of hunterTokens.filter((token) => /\w/.test(token.text))) {
      const script = hunter.slice(0, index) + hunter.slice(index + text.length);
      // Without “move” or “shoot”, or the “else” of an “else if”, it is still a valid script.
      const expected = ['move', 'shoot'].includes(text) ? 0 : 1;
      if (text === 'else' && /^\s*if/.test(hunter.slice(index + 4))) continue;
      expect(parseScript(script).errors, `${text} at ${index}`).toHaveLength(expected);
    }
  });
});

describe('lines and columns', () => {
  it.each([
    ['tabs count as one column', '\t\tmvoe', 1, 3],
    ['CRLF is one line break', 'move\r\n\r\nmvoe', 3, 1],
    ['a lone CR is a line break', 'move\r\rmvoe', 3, 1],
    ['line breaks can be mixed', 'move\n\r\n\r\n\rmvoe', 5, 1],
    ['a comment with a CR ends there', '# é\rmvoe', 2, 1],
    ['a non-breaking space is a space', 'move\u00a0mvoe', 1, 6],
    ['a byte order mark is a space', '\ufeffmvoe', 1, 2],
    ['a line separator is a space, not a line break', 'move\u2028mvoe', 1, 6],
  ])('%s', (_, script, line, column) => {
    expect(parseScript(script).errors[0]?.start).toEqual({ line, column });
  });

  it('count an emoji as two columns and é as one', () => {
    const { errors } = parseScript('🤖é');
    expect(errors[0]?.end).toEqual({ line: 1, column: 4 });
  });

  it('put something missing just after the last word, not at the end of the text', () => {
    expect(errorsIn('move\n  turn   # which way?\n\n\n')).toEqual([
      '2:7 “turn” needs “left” or “right” after it.',
    ]);
  });
});

describe('quoted text', () => {
  it('is shortened, without cutting an emoji in half', () => {
    expect(errorsIn('🤖'.repeat(21))).toEqual([
      `1:1 “${'🤖'.repeat(20)}…” isn’t a command. ${useCommand}`,
    ]);
    expect(errorsIn('x'.repeat(20))[0]).toContain(`“${'x'.repeat(20)}” isn’t`);
  });

  it('shows characters that would be invisible or reorder the message', () => {
    expect(errorsIn('mo\u200bve')[0]).toContain('“mo[U+200B]ve”');
    expect(errorsIn('\u202emove')[0]).toContain('“[U+202E]move”');
    expect(errorsIn('move\0')[0]).toContain('“move[U+0000]”');
  });
});
