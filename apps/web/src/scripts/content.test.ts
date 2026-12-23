import { programSchema, type Program, type Statement } from '@bot-arena/contracts';
import { builtInBots, builtInPrograms, formatProgram, parseScript } from '@bot-arena/script';
import { describe, expect, it } from 'vitest';
import {
  designScript,
  randomFrom,
  randomProgram,
  times,
} from '../../../../packages/script/test/helpers.ts';
import { programToRun, sameContent, scriptFile } from './content.ts';
import { makeDraft } from './draft.ts';

/** A program with `inner` inside `levels` loops. */
function nested(levels: number, inner: (firstId: number) => Statement[]): Program {
  const wrap = (id: number): Statement[] =>
    id > levels ? inner(id) : [{ id, type: 'loop', count: null, body: wrap(id + 1) }];
  return programSchema.parse({ astVersion: 1, body: wrap(1) });
}

describe('whether a script can run', () => {
  const program = builtInPrograms.sentry;

  it('needs a text script without errors, whatever its warnings', () => {
    const fixed = designScript.replace('mvoe', 'move');
    expect(parseScript(fixed).warnings).toHaveLength(1);
    expect(programToRun({ type: 'text', text: fixed })).toEqual(parseScript(fixed).program);
    for (const text of [designScript, 'loop {', 'move\n'.repeat(501), '#'.repeat(10_241)]) {
      expect(programToRun({ type: 'text', text })).toBeNull();
    }
  });

  it('needs a block script without a draft', () => {
    expect(programToRun({ type: 'blocks', program })).toBe(program);
    const draft = makeDraft([{ x: 0, y: 0, body: [{ type: 'move' }] }]);
    expect(programToRun({ type: 'blocks', program, draft })).toBeNull();
    // Then the last finished version is what the screen shows.
    expect(programToRun({ type: 'blocks', program, lostDraft: {} })).toBe(program);
  });
});

describe('the exported file of a block script', () => {
  it.each(builtInBots)('of $name is its text', ({ id, text }) => {
    const file = scriptFile({ type: 'blocks', program: builtInPrograms[id] });
    expect(file).toEqual({ text, tooManyBytes: null });
    expect(parseScript(file.text).program).toEqual(builtInPrograms[id]);
  });

  it('parses back to the same AST, for generated scripts', () => {
    const random = randomFrom(16);
    let checked = 0;
    for (let i = 0; i < 1000; i += 1) {
      const program = randomProgram(random, 5, 5);
      if (!programSchema.safeParse(program).success) continue;
      const { text, tooManyBytes } = scriptFile({ type: 'blocks', program });
      expect(tooManyBytes).toBeNull();
      expect(parseScript(text).program).toEqual(program);
      checked += 1;
    }
    expect(checked).toBeGreaterThan(700);
  });

  it('leaves out the indentation if the text would be too long with it', () => {
    const program = nested(10, (id) =>
      times(490, (index) => ({ id: id + index, type: 'turn', direction: 'right' })),
    );
    expect(parseScript(formatProgram(program).text).program).toBeNull();
    const { text, tooManyBytes } = scriptFile({ type: 'blocks', program });
    expect(tooManyBytes).toBeNull();
    expect(parseScript(text).program).toEqual(program);
  });

  it('is complete and gives its size if it can’t be made short enough', () => {
    const program = nested(0, (id) => [
      {
        id,
        type: 'if',
        branches: times(499, (index) => ({
          condition: { id: id + 1 + index, sensor: 'radar', value: 'behind' },
          body: [],
        })),
        else: null,
      },
    ]);
    const { text, tooManyBytes } = scriptFile({ type: 'blocks', program });
    expect(text).toBe(formatProgram(program).text);
    expect(tooManyBytes).toBe(text.length);
  });
});

it.each([designScript, '', '# é 🤖\r\nmove\r# end', 'move \n\n\n', 'x'.repeat(50_000)])(
  'the exported file of a text script is what the player wrote: %.30j',
  (text) => {
    expect(scriptFile({ type: 'text', text })).toEqual({ text, tooManyBytes: null });
  },
);

it('tells content apart by type and text, not by the order of its keys', () => {
  const blocks = { type: 'blocks', program: builtInPrograms.sentry } as const;
  const reordered = {
    program: { body: blocks.program.body, astVersion: 1 },
    type: 'blocks',
  } as const;
  expect(sameContent(blocks, reordered)).toBe(true);
  expect(sameContent(blocks, { type: 'blocks', program: builtInPrograms.hunter })).toBe(false);
  expect(sameContent(blocks, { type: 'text', text: scriptFile(blocks).text })).toBe(false);
  const draft = (x: number) => ({ ...blocks, draft: makeDraft([{ x, y: 0, body: [] }]) });
  expect(sameContent(blocks, draft(1))).toBe(false);
  expect(sameContent(draft(1), draft(1))).toBe(true);
  expect(sameContent(draft(1), draft(2))).toBe(false);
});
