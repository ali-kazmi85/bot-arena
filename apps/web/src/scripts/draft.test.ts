import { builtInPrograms } from '@bot-arena/script';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { randomFrom, randomProgram } from '../../../../packages/script/test/helpers.ts';
import type { BlockContent } from './content.ts';
import {
  makeDraft,
  MAX_DRAFT_LENGTH,
  MAX_DRAFT_LEVELS,
  MAX_DRAFT_NODES,
  readDraft,
  type Piece,
} from './draft.ts';
import { readRecord, writeRecord } from './record.ts';

const move = { type: 'move' };
const scan = { sensor: 'scan', value: 'wall' };
const branch = { condition: null, body: [] };
const program = builtInPrograms.sentry;
const draftOf = (...pieces: unknown[]) => ({ version: 1, pieces });
const stack = (...body: unknown[]) => draftOf({ x: 0, y: 0, body });
/** `levels` loops, one inside the other. */
const nested = (levels: number): unknown[] =>
  z
    .array(z.unknown())
    .parse(
      JSON.parse(
        `${'[{"type":"loop","count":null,"body":'.repeat(levels)}[]${'}]'.repeat(levels)}`,
      ),
    );

/** What storage gives back for a script with `draft`, in its raw JSON. */
function readWith(draft: unknown): BlockContent {
  const content = { type: 'blocks', program, draft };
  const read = readRecord(JSON.stringify({ format: 2, name: 'x', content }));
  if (!read.ok || read.script.content.type !== 'blocks')
    throw new Error('It isn’t a block script.');
  return read.script.content;
}

describe('a draft that can be read', () => {
  it.each<[string, unknown]>([
    ['nothing at all', draftOf()],
    ['an empty stack', stack()],
    [
      'every kind of statement',
      stack(move, { type: 'shoot' }, { type: 'turn', direction: 'left' }),
    ],
    ['a loop with the most repeats', stack({ type: 'loop', count: 99, body: [move] })],
    ['a missing condition', stack({ type: 'if', branches: [branch], else: null })],
    [
      'else if and else',
      stack({ type: 'if', branches: [{ condition: scan, body: [move] }, branch], else: [move] }),
    ],
    ['a loose condition, left of and above the corner', draftOf({ x: -9, y: -7, condition: scan })],
    ['the most levels', stack(...nested(MAX_DRAFT_LEVELS))],
    ['the most nodes', stack(...Array.from({ length: MAX_DRAFT_NODES }, () => move))],
  ])('is as it was: %s', (_, draft) => {
    expect(readWith(draft)).toEqual({ type: 'blocks', program, draft });
  });

  it('can be of any generated script, and has no IDs', () => {
    const random = randomFrom(181);
    for (let i = 0; i < 300; i += 1) {
      const { body } = randomProgram(random, 5, 5);
      const draft = makeDraft([{ x: random(999), y: -random(999), body }]);
      expect(JSON.stringify(draft)).not.toContain('"id"');
      expect(readDraft(JSON.parse(JSON.stringify(draft)))).toEqual(draft);
    }
  });

  it('is written the same for the same blocks', () => {
    const one: Piece = { x: 1, y: 2, body: [{ type: 'turn', direction: 'left' }] };
    const turn = { id: 7, direction: 'left' as const, type: 'turn' as const };
    const same: Piece = { body: [turn], y: 2, x: 1 };
    expect(JSON.stringify(makeDraft([one]))).toBe(JSON.stringify(makeDraft([same])));
  });
});

describe('a draft that can’t be read', () => {
  const many = Array.from({ length: MAX_DRAFT_NODES + 1 }, () => move);
  it.each<[string, unknown]>([
    ['null', null],
    ['a number', 1],
    ['blank', ' '],
    ['text', 'é 🤖'],
    ['a list', []],
    ['nothing in it', {}],
    ['no version', { pieces: [] }],
    ['an older version', { version: 0, pieces: [] }],
    ['a later version', { version: 2, pieces: [] }],
    ['a version as text', { version: '1', pieces: [] }],
    ['no pieces', { version: 1 }],
    ['pieces that aren’t a list', { version: 1, pieces: { 0: {} } }],
    ['an empty piece', draftOf(null)],
    ['a piece with no place', draftOf({ body: [move] })],
    ['a place between units', draftOf({ x: 0.5, y: 0, body: [] })],
    ['a place that is text', draftOf({ x: '1', y: 0, body: [] })],
    ['a place too far away to count', draftOf({ x: 1e300, y: 0, body: [] })],
    ['neither a stack nor a condition', draftOf({ x: 0, y: 0 })],
    ['a condition of an unknown kind', draftOf({ x: 0, y: 0, condition: { sensor: 'nose' } })],
    ['a loose condition that is missing', draftOf({ x: 0, y: 0, condition: null })],
    [
      'a result of the other sensor',
      draftOf({ x: 0, y: 0, condition: { ...scan, value: 'left' } }),
    ],
    ['an unknown statement', stack({ type: 'jump' })],
    ['an unknown direction', stack({ type: 'turn', direction: 'up' })],
    ['a loop with no count', stack({ type: 'loop', body: [] })],
    ['a loop of 0', stack({ type: 'loop', count: 0, body: [] })],
    ['a loop of 100', stack({ type: 'loop', count: 100, body: [] })],
    ['an if with no branches', stack({ type: 'if', branches: [], else: null })],
    ['a branch with no condition key', stack({ type: 'if', branches: [{ body: [] }], else: null })],
    ['a level too many', stack(...nested(MAX_DRAFT_LEVELS + 1))],
    ['far too many levels', stack(...nested(1000))],
    ['a node too many', stack(...many)],
    [
      'a node too many, over two pieces',
      draftOf(...[many.slice(1), [move]].map((body) => ({ x: 0, y: 0, body }))),
    ],
    ['too much text', draftOf({ x: 0, y: 0, body: [], more: 'x'.repeat(MAX_DRAFT_LENGTH) })],
  ])('leaves the last finished script, and is kept: %s', (_, draft) => {
    const content = readWith(draft);
    expect(content).toEqual({ type: 'blocks', program, lostDraft: draft });
    // A new name writes the script again.
    const again = readRecord(writeRecord({ name: 'y', content }));
    expect(again).toEqual({ ok: true, script: { name: 'y', content } });
  });

  it('is let go if it can’t even be written again', () => {
    const content = `{"type":"blocks","program":${JSON.stringify(program)},"draft":${'['.repeat(60_000)}${']'.repeat(60_000)}}`;
    const read = readRecord(`{"format":2,"name":"x","content":${content}}`);
    if (!read.ok) throw new Error('The script is gone too.');
    expect(() => writeRecord(read.script)).not.toThrow();
    expect(read.script.content).toMatchObject({ type: 'blocks', program });
  });
});

it('extra fields are left out', () => {
  expect(readDraft({ ...stack({ ...move, more: 1 }), more: 1 })).toEqual(stack(move));
});

it('a script is of the older format until it has a draft, so that older releases can read it', () => {
  const formatOf = (content: BlockContent) =>
    (JSON.parse(writeRecord({ name: 'x', content })) as { format: number }).format;
  expect(formatOf({ type: 'blocks', program })).toBe(1);
  expect(formatOf({ type: 'blocks', program, draft: makeDraft([]) })).toBe(2);
  expect(formatOf({ type: 'blocks', program, lostDraft: 'x' })).toBe(2);
});
