import { builtInPrograms, MAX_PROBLEMS } from '@bot-arena/script';
import { expect, it } from 'vitest';
import type { Content } from '../../scripts/content.ts';
import { whyNotRun } from './messages.ts';

const text = (typed: string): Content => ({ type: 'text', text: typed });
const { hunter } = builtInPrograms;
const unfinished: Content = {
  type: 'blocks',
  program: hunter,
  draft: { version: 1, pieces: [] },
};
const noText = 'Type at least one command to run this bot.';

it.each<[string, Content, number, string | null]>([
  ['fine text', text('move'), 0, null],
  ['text with only a warning', text('loop { move }\nmove'), 0, null],
  ['one error', text('mvoe'), 0, 'Fix the error to run this bot.'],
  ['two errors', text('mvoe\nshot'), 0, 'Fix the 2 errors to run this bot.'],
  [
    'more errors than the parser lists',
    text('x\n'.repeat(MAX_PROBLEMS + 1)),
    0,
    'Fix the errors to run this bot.',
  ],
  ['too much text', text(`move #${'x'.repeat(10_240)}`), 0, 'Fix the error to run this bot.'],
  ['no text', text(''), 0, noText],
  ['blank text', text(' \r\n\t'), 0, noText],
  ['only a comment', text('# move'), 0, noText],
  ['a loop with nothing in it', text('loop { }'), 0, null],
  ['fine blocks', { type: 'blocks', program: hunter }, 0, null],
  // Then the last finished version is what the player sees.
  ['a draft that can’t be read', { type: 'blocks', program: hunter, lostDraft: 7 }, 0, null],
  ['one problem', unfinished, 1, 'Fix the problem with the blocks to run this bot.'],
  ['two problems', unfinished, 2, 'Fix the 2 problems with the blocks to run this bot.'],
  // Until the editor is there to count them.
  ['blocks not yet shown', unfinished, 0, 'Fix the problems with the blocks to run this bot.'],
  [
    'no blocks',
    { type: 'blocks', program: { astVersion: 1, body: [] } },
    0,
    'Add at least one block to run this bot.',
  ],
])('says why a script can’t run: %s', (_, content, blockProblems, expected) => {
  expect(whyNotRun(content, blockProblems)).toBe(expected);
  const toSubmit = expected?.replace('to run', 'to submit') ?? null;
  expect(whyNotRun(content, blockProblems, 'submit')).toBe(toSubmit);
});
