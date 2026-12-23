import { builtInPrograms } from '@bot-arena/script';
import { describe, expect, it } from 'vitest';
import {
  designScript,
  pick,
  randomFrom,
  randomProgram,
  times,
} from '../../../../packages/script/test/helpers.ts';
import type { Script } from './content.ts';
import { makeDraft } from './draft.ts';
import { FORMAT, MAX_RECORD_LENGTH, readRecord, writeRecord } from './record.ts';

const text: Script = { name: 'Hunter copy', content: { type: 'text', text: designScript } };
const blocks: Script = {
  name: 'Hunter',
  content: { type: 'blocks', program: builtInPrograms.hunter },
};
const unfinished: Script = {
  name: 'Loose',
  content: {
    type: 'blocks',
    program: builtInPrograms.sentry,
    draft: makeDraft([
      { x: 5, y: -5, body: [{ type: 'loop', count: 3, body: [{ type: 'shoot' }] }] },
      { x: 0, y: 90, condition: { sensor: 'radar', value: 'left' } },
    ]),
  },
};
const record = { format: 1, name: 'x', content: { type: 'text', text: 'move' } };

it.each([
  text,
  blocks,
  unfinished,
  { name: '🤖', content: { type: 'text', text: '' } },
  { name: '"\\', content: { type: 'text', text: '\0\r\n\u2028"\\ é 🤖 \ud83e' } },
] satisfies Script[])('a stored script reads back the same: $name', (script) => {
  expect(readRecord(writeRecord(script))).toEqual({ ok: true, script });
});

it('generated block scripts read back the same', () => {
  const random = randomFrom(3);
  for (let i = 0; i < 300; i += 1) {
    const script: Script = {
      name: 'x',
      content: { type: 'blocks', program: randomProgram(random, 4) },
    };
    expect(readRecord(writeRecord(script))).toEqual({ ok: true, script });
  }
});

describe('data that isn’t a script of this format', () => {
  const nestedLoops = (levels: number) =>
    `{"format":1,"name":"x","content":{"type":"blocks","program":{"astVersion":1,"body":${'[{"id":1,"type":"loop","count":null,"body":'.repeat(levels)}[]${'}]'.repeat(levels)}}}}`;

  it.each<[raw: string, name: string | null]>([
    ['', null],
    [' ', null],
    ['null', null],
    ['1', null],
    ['"move"', null],
    ['[]', null],
    ['{}', null],
    ['{"format":1', null],
    ['undefined', null],
    ['[object Object]', null],
    [JSON.stringify([record]), null],
    [JSON.stringify({ ...record, format: 0 }), 'x'],
    [JSON.stringify({ ...record, format: -1 }), 'x'],
    [JSON.stringify({ ...record, format: 1.5 }), 'x'],
    [JSON.stringify({ ...record, format: '1' }), 'x'],
    [JSON.stringify({ ...record, format: undefined }), 'x'],
    [JSON.stringify({ ...record, name: undefined }), null],
    [JSON.stringify({ ...record, name: '' }), null],
    [JSON.stringify({ ...record, name: ' ' }), null],
    [JSON.stringify({ ...record, name: 7 }), null],
    [JSON.stringify({ ...record, name: 'a\nb' }), null],
    [JSON.stringify({ ...record, name: 'x'.repeat(41) }), null],
    [JSON.stringify({ ...record, more: 1 }), 'x'],
    [JSON.stringify({ ...record, content: null }), 'x'],
    [JSON.stringify({ ...record, content: {} }), 'x'],
    [JSON.stringify({ ...record, content: { type: 'text' } }), 'x'],
    [JSON.stringify({ ...record, content: { type: 'text', text: 1 } }), 'x'],
    [JSON.stringify({ ...record, content: { type: 'text', text: '', more: 1 } }), 'x'],
    [JSON.stringify({ ...record, content: { type: 'voice', text: '' } }), 'x'],
    [JSON.stringify({ ...record, content: { type: 'blocks', text: '' } }), 'x'],
    [JSON.stringify({ ...record, content: { type: 'blocks', program: {} } }), 'x'],
    ['{"__proto__":{"format":1},"name":"x"}', 'x'],
    [nestedLoops(11), 'x'],
    [nestedLoops(4_000), 'x'],
    ['['.repeat(MAX_RECORD_LENGTH), null],
  ])('is damaged: %.80s', (raw, name) => {
    expect(readRecord(raw)).toEqual({ ok: false, reason: 'damaged', name });
  });

  it('is newer if a later release wrote it', () => {
    for (const later of [
      { ...record, format: FORMAT + 1 },
      { format: 9, name: 'x', other: [] },
    ]) {
      const read = readRecord(JSON.stringify(later));
      expect(read).toEqual({ ok: false, reason: 'newer', name: 'x' });
    }
  });

  it('is damaged past the length limit, and not at it', () => {
    const empty = writeRecord({ name: 'x', content: { type: 'text', text: '' } });
    const room = MAX_RECORD_LENGTH - empty.length;
    const ofLength = (length: number) =>
      readRecord(writeRecord({ name: 'x', content: { type: 'text', text: 'x'.repeat(length) } }));
    expect(ofLength(room).ok).toBe(true);
    expect(ofLength(room + 1).ok).toBe(false);
  });

  it('never makes reading throw or give something else, however it was damaged', () => {
    const random = randomFrom(2026);
    const originals = [writeRecord(text), writeRecord(blocks), writeRecord(unfinished)];
    const pieces = ['', '"', '}', '{', ',', '0', 'null', '\\', '\ud83e', '\0', '"format":2,'];
    let readable = 0;
    for (let i = 0; i < 4000; i += 1) {
      let raw = pick(random, originals);
      for (const edit of times(1 + random(3), () => random(raw.length))) {
        raw = raw.slice(0, edit) + pick(random, pieces) + raw.slice(edit + random(8));
      }
      const read = readRecord(raw);
      if (!read.ok) continue;
      readable += 1;
      expect(readRecord(writeRecord(read.script))).toEqual(read);
    }
    // Some edits only change the player's text.
    expect(readable).toBeGreaterThan(100);
    expect(readable).toBeLessThan(3000);
  });
});
