import { Buffer } from 'node:buffer';
import { performance } from 'node:perf_hooks';
import { measureProgram, programSchema } from '@bot-arena/contracts';
import type { Condition, Program, Statement } from '@bot-arena/contracts';
import { describe, expect, it } from 'vitest';
import { formatProgram, MAX_TEXT_BYTES, parseScript } from '../src/index.ts';
import { SENSORS } from '../src/words.ts';
import { hunter, nodesOf, randomFrom, randomProgram, times, wordsOf } from './helpers.ts';

const isValid = (program: Program) => programSchema.safeParse(program).success;

/** A program with its nodes numbered in reading order. */
function programOf(...body: Statement[]): Program {
  let id = 0;
  const next = () => (id += 1);
  const number = (statements: Statement[]): Statement[] =>
    statements.map((statement) => {
      const own = { id: next() };
      if (statement.type === 'loop') {
        return { ...statement, ...own, body: number(statement.body) };
      }
      if (statement.type !== 'if') return { ...statement, ...own };
      const branches = statement.branches.map(({ condition, body: inner }) => ({
        condition: { ...condition, id: next() },
        body: number(inner),
      }));
      return { ...statement, ...own, branches, else: statement.else && number(statement.else) };
    });
  const program: Program = { astVersion: 1, body: number(body) };
  if (!isValid(program)) throw new Error('The test needs a valid program.');
  return program;
}

const id = 0;
const move: Statement = { id, type: 'move' };
const shoot: Statement = { id, type: 'shoot' };
const left: Statement = { id, type: 'turn', direction: 'left' };
const right: Statement = { id, type: 'turn', direction: 'right' };
const wall: Condition = { id, sensor: 'scan', value: 'wall' };
const behind: Condition = { id, sensor: 'radar', value: 'behind' };
const conditions: Condition[] = [
  ...SENSORS.scan.map((value) => ({ id, sensor: 'scan' as const, value })),
  ...SENSORS.radar.map((value) => ({ id, sensor: 'radar' as const, value })),
];

const loop = (count: number | null, ...body: Statement[]): Statement => ({
  id,
  type: 'loop',
  count,
  body,
});
const ifs = (
  branches: [Condition, ...Statement[]][],
  otherwise: Statement[] | null = null,
): Statement => ({
  id,
  type: 'if',
  branches: branches.map(([condition, ...body]) => ({ condition, body })),
  else: otherwise,
});
const nest = (levels: number, wrap: (inner: Statement[]) => Statement, inner: Statement[]) =>
  times(levels, () => wrap).reduce((body, wrapOnce) => [wrapOnce(body)], inner);

/** Checks what has to be true for every valid program. Returns whether the parser takes its text. */
function checkFormat(program: Program): boolean {
  const { text, lines, bytes } = formatProgram(program);
  const written = text.split('\n');
  expect(bytes).toBe(Buffer.byteLength(text));
  expect(text.match(/[{}]|[^\s{}]+/g) ?? []).toEqual(wordsOf(program.body));

  // Every node is on a line with its own first words, and every other line only closes a block.
  // As both are in reading order, no node can be on another node's line.
  const nodes = nodesOf(program.body);
  expect([...lines.keys()]).toEqual(nodes.map((node) => node.id));
  const numbers = [...lines.values()];
  expect(numbers).toEqual(numbers.toSorted((a, b) => a - b));
  for (const node of nodes) {
    const start = node.words.slice(0, node.words.indexOf('{') + 1 || undefined).join(' ');
    expect(written[(lines.get(node.id) ?? 0) - 1]).toContain(start);
  }
  const withNodes = written.filter((line) => !/^ *(\}|\} else \{|)$/.test(line));
  expect(new Set(numbers).size).toBe(withNodes.length);

  const parsed = parseScript(text);
  if (bytes > MAX_TEXT_BYTES) {
    expect(parsed).toMatchObject({ program: null, nodes: null, bytes });
    expect(parsed.errors).toHaveLength(1);
    return false;
  }
  expect(parsed.errors).toEqual([]);
  expect(parsed.program).toEqual(program);
  const starts = [...parsed.positions].map(([node, { start }]) => [node, start.line]);
  expect([...lines]).toEqual(starts);
  return true;
}

describe('the layout', () => {
  it("is exactly the design's 16 lines for Hunter", () => {
    const { program } = parseScript(hunter);
    if (!program) throw new Error('Hunter has errors.');
    const { text, lines } = formatProgram(program);
    expect(text.split('\n')).toEqual([
      'loop {',
      '  if scan is enemy {',
      '    shoot',
      '  } else if scan is wall {',
      '    turn right',
      '    move',
      '  } else if radar is left {',
      '    turn left',
      '  } else if radar is right {',
      '    turn right',
      '  } else if radar is behind {',
      '    turn right',
      '  } else {',
      '    move',
      '  }',
      '}',
    ]);
    expect([...lines.values()]).toEqual([1, 2, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14]);
  });

  it('puts the “}” of an empty block on its own line', () => {
    const program = programOf(loop(5), ifs([[wall], [behind]], []), loop(null, ifs([[wall]])));
    const { text, lines } = formatProgram(program);
    expect(text).toBe(`loop 5 {
}
if scan is wall {
} else if radar is behind {
} else {
}
loop {
  if scan is wall {
  }
}`);
    expect([...lines]).toEqual([
      [1, 1],
      [2, 3],
      [3, 3],
      [4, 4],
      [5, 7],
      [6, 8],
      [7, 8],
    ]);
  });

  it('is empty for an empty script', () => {
    expect(formatProgram(programOf())).toEqual({ text: '', lines: new Map(), bytes: 0 });
  });
});

it('an unfinished script shows where a condition is missing, and doesn’t parse', () => {
  const branches = [
    { condition: null, body: [{ type: 'move' as const }] },
    { condition: { sensor: 'scan' as const, value: 'wall' as const }, body: [] },
    { condition: null, body: [] },
  ];
  const { text, lines } = formatProgram({ body: [{ type: 'if', branches, else: null }] });
  expect(text).toBe(`if … {
  move
} else if scan is wall {
} else if … {
}`);
  expect(lines.size).toBe(0);
  expect(parseScript(text).program).toBeNull();
});

describe('formatting and then parsing', () => {
  it('returns the same AST, IDs included, for 1,000 generated ASTs', () => {
    const random = randomFrom(12);
    let same = 0;
    for (let i = 0; i < 1500; i += 1) {
      const program = randomProgram(random, 5, 5);
      if (isValid(program) && checkFormat(program)) same += 1;
    }
    expect(same).toBeGreaterThanOrEqual(1000);
  });

  it('returns the same AST for deep ones, unless the text is over 10 KB', () => {
    const random = randomFrom(10);
    const seen = { same: 0, tooLong: 0, deepest: 0 };
    for (let i = 0; i < 1500; i += 1) {
      const program = randomProgram(random, 10, 5);
      if (!isValid(program)) continue;
      seen[checkFormat(program) ? 'same' : 'tooLong'] += 1;
      if (measureProgram(program).levels === 10) seen.deepest += 1;
    }
    expect(seen.same).toBeGreaterThan(300);
    expect(seen.tooLong).toBeGreaterThan(10);
    expect(seen.deepest).toBeGreaterThan(100);
  });

  it.each<[name: string, statements: Statement[]]>([
    ['every action', [move, shoot, left, right]],
    ['every loop count', [null, ...times(99, (index) => index + 1)].map((count) => loop(count))],
    ['every condition in an if', conditions.map((condition) => ifs([[condition, move]]))],
    ['every condition in an else if', [ifs(conditions.map((condition) => [condition, move]))]],
    ['10 levels of loop', nest(10, (inner) => loop(null, ...inner), [move])],
    ['10 levels of if', nest(10, (inner) => ifs([[wall, ...inner]]), [move])],
    ['10 levels of else if', nest(10, (inner) => ifs([[wall], [behind, ...inner]]), [move])],
    ['10 levels of else', nest(10, (inner) => ifs([[wall]], inner), [move])],
    ['500 nodes', times(500, () => right)],
  ])('returns the same AST for %s', (_, statements) => {
    expect(checkFormat(programOf(...statements))).toBe(true);
  });

  it('returns the same AST for every mix of empty and full blocks', () => {
    const bodies = [[], [move], [shoot, left], [right, loop(2, move)]];
    for (const first of bodies) {
      for (const second of bodies) {
        for (const last of [null, ...bodies]) {
          const program = programOf(
            ifs(
              [
                [wall, ...first],
                [behind, ...second],
              ],
              last,
            ),
            move,
          );
          expect(checkFormat(program)).toBe(true);
        }
      }
    }
  });

  it('gives identical text every time, and leaves the AST alone', () => {
    const random = randomFrom(3);
    for (let i = 0; i < 300; i += 1) {
      const program = randomProgram(random, 4);
      const copy = structuredClone(program);
      const first = formatProgram(program);
      expect(formatProgram(program)).toEqual(first);
      expect(formatProgram(copy)).toEqual(first);
      expect(program).toEqual(copy);
    }
  });
});

describe('text over 10 KB', () => {
  const inLoops = (...inner: Statement[]) =>
    programOf(...nest(10, (body) => loop(null, ...body), inner));
  const rights = (count: number) => times(count, () => right);

  it('starts one byte past what the parser takes', () => {
    const [fits, over] = [move, shoot].map((last) => inLoops(...rights(320), shoot, last));
    if (!fits || !over) throw new Error('Two programs are needed.');
    expect(formatProgram(fits).bytes).toBe(10_240);
    expect(checkFormat(fits)).toBe(true);
    expect(formatProgram(over).bytes).toBe(10_241);
    expect(checkFormat(over)).toBe(false);
  });

  it.each<[name: string, program: Program, bytes: number]>([
    ['490 turns in 10 loops', inLoops(...rights(490)), 15_459],
    ['499 conditions', programOf(ifs(times(499, () => [wall]))), 12_469],
    [
      '490 of the longest conditions in 9 loops',
      programOf(...nest(9, (body) => loop(null, ...body), [ifs(times(490, () => [behind]))])),
      22_777,
    ],
  ])('is complete, with every line, for %s', (_, program, bytes) => {
    expect(measureProgram(program).nodes).toBe(500);
    expect(formatProgram(program).bytes).toBe(bytes);
    const started = performance.now();
    for (let i = 0; i < 100; i += 1) formatProgram(program);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(checkFormat(program)).toBe(false);
  });
});
