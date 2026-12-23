import { performance } from 'node:perf_hooks';
import { MAX_NODES, measureProgram } from '@bot-arena/contracts';
import { describe, expect, it } from 'vitest';
import { MAX_TEXT_BYTES, parseScript } from '../src/index.ts';
import { errorsIn, times } from './helpers.ts';

const tooLong = (bytes: string) =>
  `A script can have at most 10 KB of text (10,240 bytes), but this one has ${bytes} bytes.`;

describe('the 10 KB limit', () => {
  it.each([
    ['ASCII', 'x', 1],
    ['é', 'é', 2],
    ['€', '€', 3],
    ['an emoji', '🤖', 4],
    ['half an emoji', '\ud83e', 3],
  ])('counts %s in UTF-8 bytes', (_, character, size) => {
    const comment = `#${character.repeat(100)}`;
    const full = `${comment}\n`.padEnd(comment.length + 1 + MAX_TEXT_BYTES - 100 * size - 2);
    expect(parseScript(full)).toMatchObject({ errors: [], bytes: 10_240, nodes: 0 });
    expect(parseScript(`${full} `)).toMatchObject({ program: null, bytes: 10_241, nodes: null });
    expect(errorsIn(`${full} `)).toEqual([`2:${10_240 - 100 * size - 1} ${tooLong('10,241')}`]);
  });

  it('counts both characters of a CRLF', () => {
    expect(parseScript('\r\n'.repeat(5120))).toMatchObject({ errors: [], bytes: 10_240 });
    expect(errorsIn('\r\n'.repeat(5121))).toEqual([`5121:1 ${tooLong('10,242')}`]);
  });

  it('points at the first character that does not fit', () => {
    expect(errorsIn(`${'x'.repeat(10_239)}🤖 move`)).toEqual([`1:10240 ${tooLong('10,248')}`]);
  });

  it('is the only error, because longer text is not read', () => {
    const { errors, warnings, positions } = parseScript('loop { } mvoe\n'.repeat(1000));
    expect(errors).toHaveLength(1);
    expect(warnings).toEqual([]);
    expect(positions.size).toBe(0);
  });

  it('refuses 5 MB quickly', () => {
    const started = performance.now();
    expect(parseScript('loop{'.repeat(1_000_000)).errors).toHaveLength(1);
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

describe('the node limit', () => {
  it.each([
    ['actions', (nodes: number) => 'move\n'.repeat(nodes), '501:1'],
    ['a loop', (nodes: number) => `loop {\n${'move\n'.repeat(nodes - 1)}}`, '501:1'],
    [
      'conditions',
      (nodes: number) => `${'if scan is wall{}\n'.repeat(248)}${'move\n'.repeat(nodes - 496)}`,
      '253:1',
    ],
  ])('allows 500 and refuses 501, pointing at the first one over, in %s', (_, script, place) => {
    const { program, nodes } = parseScript(script(MAX_NODES));
    expect(measureProgram(program).nodes).toBe(500);
    expect(nodes).toBe(500);
    expect(parseScript(script(501))).toMatchObject({ program: null, nodes: 501 });
    expect(errorsIn(script(501))).toEqual([
      `${place} A script can have at most 500 nodes, but this one has 501.`,
    ]);
  });

  it('points at a condition that is one too many', () => {
    expect(errorsIn(`${'move\n'.repeat(499)}if scan is wall { }`)).toEqual([
      '500:4 A script can have at most 500 nodes, but this one has 501.',
    ]);
  });

  it('is reported even after 20 other errors', () => {
    const { errors } = parseScript(`${'jump\n'.repeat(30)}${'move\n'.repeat(501)}`);
    expect(errors).toHaveLength(21);
    expect(errors.at(-1)?.message).toContain('at most 500 nodes');
  });
});

describe('the nesting limit', () => {
  const nest = (levels: number, open: (level: number) => string) =>
    `${times(levels, open).join('\n')}\nmove\n${'}'.repeat(levels)}`;

  it.each<[name: string, open: (level: number) => string, column: number]>([
    ['loops', () => 'loop {', 1],
    ['ifs', () => 'if scan is wall {', 1],
    ['else blocks', () => 'if scan is wall { } else {', 1],
    ['else ifs', () => 'if scan is wall { } else if radar is left {', 1],
    ['a mix', (level) => (level % 2 ? 'loop 5 {' : 'if scan is wall {'), 1],
  ])('allows 10 levels and refuses 11, pointing at the eleventh, in %s', (_, open, column) => {
    const { program } = parseScript(nest(10, open));
    expect(measureProgram(program).levels).toBe(10);
    expect(parseScript(nest(11, open)).program).toBeNull();
    expect(errorsIn(nest(11, open))).toEqual([
      `11:${column} A script can be at most 10 levels deep, but this one has 11.`,
    ]);
  });

  it('is one error however deep the script goes', () => {
    expect(errorsIn(nest(1000, () => 'loop {'))).toEqual([
      '11:1 A script can be at most 10 levels deep, but this one has 1000.',
      '501:1 A script can have at most 500 nodes, but this one has 1001.',
    ]);
  });

  it('gives the depth of the deepest block, even if it is not the last one', () => {
    expect(errorsIn(`${nest(12, () => 'loop {')}\nloop { }`)).toEqual([
      '11:1 A script can be at most 10 levels deep, but this one has 12.',
    ]);
  });

  it('keeps an else if at the level of its if', () => {
    const chain = `if scan is wall { }${' else if scan is wall { }'.repeat(20)}`;
    expect(errorsIn(chain)).toEqual([]);
  });

  it('is not reported when a missing “}” makes blocks look nested', () => {
    expect(errorsIn('loop 2 {\n move\n'.repeat(12))).toEqual([
      '23:8 This “{” and 11 more before it are never closed. Each one needs a “}”.',
    ]);
  });
});
