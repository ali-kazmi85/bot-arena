import { EditorState } from '@codemirror/state';
import { parseScript } from '@bot-arena/script';
import { expect, it } from 'vitest';
import { pick, randomFrom, textAt, times } from '../../../../packages/script/test/helpers.ts';
import { offsetOf, readScript, scriptIn } from './script.ts';

const open = (text: string) => EditorState.create({ doc: text, extensions: readScript(text) });

const PIECES = [
  'move',
  'mvoe',
  '{',
  '}',
  ' ',
  '\t',
  '# é',
  '🤖',
  '\ud83e',
  '\0',
  '\u2028',
  '\ufeff',
];
const BREAKS = ['\n', '\r\n', '\r'];

const linesOf = (text: string) => text.split(/\r\n?|\n/);

it('keeps any text exactly as it was, with its line breaks, until it changes', () => {
  const random = randomFrom(19);
  for (let i = 0; i < 500; i += 1) {
    const text = times(random(30), () => pick(random, [...PIECES, ...BREAKS, ...BREAKS])).join('');
    expect(scriptIn(open(text)).text).toBe(text);
  }
});

it('keeps the line breaks of every line that random edits leave alone', () => {
  const random = randomFrom(1919);
  for (let i = 0; i < 500; i += 1) {
    const usual = pick(random, BREAKS);
    let expected = times(random(12), () => pick(random, PIECES) + pick(random, ['', usual])).join(
      '',
    );
    // A change that has no line break yet to go by gets “\n”.
    if (!/[\r\n]/.test(expected)) expected += usual;
    let state = open(expected);
    for (let edit = 0; edit < 8; edit += 1) {
      const lines = linesOf(expected);
      const [a, b] = [random(state.doc.length + 1), random(state.doc.length + 1)];
      const [from, to] = [Math.min(a, b), Math.min(Math.max(a, b), Math.min(a, b) + 6)];
      const added = times(random(4), () => pick(random, [...PIECES, ...BREAKS])).join('');
      state = state.update({ changes: { from, to, insert: state.toText(added) } }).state;
      const plain = lines.join('\n');
      const changed = plain.slice(0, from) + linesOf(added).join('\n') + plain.slice(to);
      expected = linesOf(changed).join(usual);
      expect(scriptIn(state).text).toBe(expected);
    }
  }
});

it('changes only the lines that an edit touches in a text with several kinds of line break', () => {
  const text = 'a\r\nb\nc\rd\r\ne';
  const edit = (from: number, to: number, insert = '') =>
    scriptIn(open(text).update({ changes: { from, to, insert } }).state).text;
  expect(edit(2, 3, 'B')).toBe('a\r\nB\nc\rd\r\ne');
  expect(edit(3, 3, '\n')).toBe('a\r\nb\r\n\nc\rd\r\ne');
  expect(edit(1, 5)).toBe('a\rd\r\ne');
  // Two at once, the second one after lines that the first one removed.
  const both = {
    changes: [
      { from: 1, to: 4 },
      { from: 7, insert: '!\n' },
    ],
  };
  expect(scriptIn(open(text).update(both).state).text).toBe('ac\rd!\r\n\r\ne');
});

it('never joins two line breaks into one', () => {
  const state = open('a\rb\nc').update({ changes: { from: 2, to: 3 } }).state;
  expect(state.doc.lines).toBe(3);
  expect(linesOf(scriptIn(state).text)).toEqual(['a', '', 'c']);
});

it('says what the parser says, at the same places', () => {
  const text = 'move\r\n\tmvoe # 🤖\r🤖 scan\n  turn';
  const state = open(text);
  const { result } = scriptIn(state);
  expect(result).toEqual(parseScript(text));
  expect(result.errors).toHaveLength(3);
  for (const problem of [...result.errors, ...result.words]) {
    const [from, to] = [offsetOf(state.doc, problem.start), offsetOf(state.doc, problem.end)];
    expect(state.sliceDoc(from, to)).toBe(textAt(text, problem));
  }
});
