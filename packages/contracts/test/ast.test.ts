import { describe, expect, it } from 'vitest';
import { matchFixtures } from '../fixtures/index.ts';
import { measureProgram, programSchema } from '../src/index.ts';
import type { Statement } from '../src/index.ts';
import { loop, move, prdExample, program, randomFrom, when } from './helpers.ts';

function problems(input: unknown) {
  const { error } = programSchema.safeParse(input);
  return error?.issues.map(({ path, message }) => `${path.join('.')}: ${message}`) ?? [];
}

const times = <T>(count: number, make: () => T) => Array.from({ length: count }, make);

/** Wraps `inner` until it is `levels` deep, picking each level's kind with `pick`. */
function nest(levels: number, pick: (level: number) => number): Statement[] {
  let body = [move()];
  for (let level = 0; level < levels; level += 1) {
    const kinds = [() => loop(body), () => when(body), () => when([], body)];
    const wrapped = kinds[pick(level) % kinds.length]?.();
    if (wrapped) body = [wrapped];
  }
  return body;
}

function randomBody(random: (limit: number) => number, depth: number): Statement[] {
  return times(random(4), (): Statement => {
    const kind = random(depth > 0 ? 5 : 3);
    if (kind === 0) return move();
    if (kind === 1) return { id: 0, type: 'shoot' };
    if (kind === 2) return { id: 0, type: 'turn', direction: random(2) ? 'left' : 'right' };
    if (kind === 3) return loop(randomBody(random, depth - 1), random(100) || null);
    return {
      id: 0,
      type: 'if',
      branches: times(1 + random(3), () => ({
        condition: random(2)
          ? { id: 0, sensor: 'scan' as const, value: 'energy' as const }
          : { id: 0, sensor: 'radar' as const, value: 'behind' as const },
        body: randomBody(random, depth - 1),
      })),
      else: random(2) ? randomBody(random, depth - 1) : null,
    };
  });
}

describe("the PRD's examples", () => {
  it('accepts the AST example', () => {
    expect(problems(JSON.parse(prdExample('AST')))).toEqual([]);
  });

  it('gives Hunter 14 nodes and 2 levels', () => {
    const hunter = matchFixtures['full-match'].scripts.B;
    const words = (statements: Statement[]): string[] =>
      statements.flatMap((statement) => {
        if (statement.type === 'turn') return ['turn', statement.direction];
        if (statement.type === 'loop') {
          const count = statement.count === null ? [] : [String(statement.count)];
          return ['loop', ...count, '{', ...words(statement.body), '}'];
        }
        if (statement.type !== 'if') return [statement.type];
        const branches = statement.branches.flatMap(({ condition, body }, index) => [
          ...(index === 0 ? ['if'] : ['else', 'if']),
          ...[condition.sensor, 'is', condition.value, '{', ...words(body), '}'],
        ]);
        return [
          ...branches,
          ...(statement.else ? ['else', '{', ...words(statement.else), '}'] : []),
        ];
      });

    expect(words(hunter.body)).toEqual(prdExample('Example: Hunter').trim().split(/\s+/));
    expect(measureProgram(hunter)).toEqual({ nodes: 14, levels: 2 });
  });
});

describe('limits', () => {
  it.each([
    ['actions', (nodes: number) => times(nodes, move)],
    ['a loop', (nodes: number) => [loop(times(nodes - 1, move))]],
    ['conditions', (nodes: number) => [...times(248, () => when([])), ...times(nodes - 496, move)]],
    ['an else', (nodes: number) => [when([], times(nodes - 2, move))]],
  ])('accepts 500 nodes and rejects 501 in %s', (_, body) => {
    expect(problems(program(body(500)))).toEqual([]);
    expect(problems(program(body(501)))).toEqual([
      'body: A script can have at most 500 nodes, but this one has 501.',
    ]);
  });

  it('accepts 10 levels and rejects 11, however they are nested', () => {
    const random = randomFrom(11);
    const shapes = [
      ...[0, 1, 2].map((kind) => () => kind),
      ...times(50, () => {
        const kinds = times(11, () => random(3));
        return (level: number) => kinds[level] ?? 0;
      }),
    ];
    for (const shape of shapes) {
      expect(problems(program(nest(10, shape)))).toEqual([]);
      expect(problems(program(nest(11, shape)))).toEqual([
        'body: A script can be at most 10 levels deep, but this one has 11.',
      ]);
    }
  });

  it('counts an else if at the level of its if', () => {
    const chain = when([move()]);
    if (chain.type === 'if')
      chain.branches = times(20, () => structuredClone(chain.branches)).flat();
    expect(measureProgram(program([chain]))).toEqual({ nodes: 41, levels: 1 });
  });

  it('rejects a script nested 100,000 deep without running out of stack', () => {
    const text =
      '{"astVersion":1,"body":[' + '{"id":1,"type":"loop","count":null,"body":['.repeat(1e5);
    expect(problems(JSON.parse(text + ']}'.repeat(1e5) + ']}'))).toHaveLength(2);
  });

  it.each([null, 1, 50, 99])('accepts a loop count of %s', (count) => {
    expect(problems(program([loop([move()], count)]))).toEqual([]);
  });

  it.each([0, 100, -1, 1.5, NaN, Infinity, 1e21, '5', '', true, [], {}, undefined])(
    'rejects a loop count of %j',
    (count) => {
      const input = program([loop([move()])]);
      const found = problems({ ...input, body: [{ ...input.body[0], count }] });
      expect(found[0]).toMatch(/^body\.0\.count: /);
    },
  );
});

describe('shapes', () => {
  it.each([
    ['an empty script', []],
    ['an empty loop', [loop([])]],
    ['an empty if and else', [when([], [])]],
  ])('accepts %s', (_, body) => {
    expect(problems(program(body))).toEqual([]);
  });

  it.each([
    ['an if without branches', { id: 1, type: 'if', branches: [], else: null }],
    ['an unknown statement', { id: 1, type: 'jump' }],
    ['a condition as a statement', { id: 1, sensor: 'scan', value: 'enemy' }],
    ['a turn around', { id: 1, type: 'turn', direction: 'around' }],
    ['junk in place of branches', { id: 1, type: 'if', branches: [null, 1], else: 'x' }],
  ])('rejects %s', (_, statement) => {
    expect(problems({ astVersion: 1, body: [statement] })).not.toEqual([]);
  });

  it.each([
    ['scan', 'left'],
    ['scan', 'ahead'],
    ['radar', 'enemy'],
    ['radar', 'empty'],
    ['health', 'low'],
  ])('rejects "%s is %s"', (sensor, value) => {
    const branches = [{ condition: { id: 2, sensor, value }, body: [] }];
    const statement = { id: 1, type: 'if', branches, else: null };
    expect(problems({ astVersion: 1, body: [statement] })).toHaveLength(1);
  });

  it.each([null, undefined, 'loop { move }', 1, [], {}, { astVersion: 2, body: [] }])(
    'rejects %j as a script',
    (input) => {
      expect(problems(input)).not.toEqual([]);
    },
  );
});

describe('node IDs', () => {
  it('names the first node that is out of order', () => {
    const input = program([when([move()], [move()])]);
    const [statement] = input.body;
    if (statement?.type === 'if') statement.branches.push(...structuredClone(statement.branches));
    expect(problems(input)).toEqual([
      'body.0.branches.1.condition.id: Node IDs must follow reading order: expected 4, not 2.',
    ]);
  });

  it('accepts generated scripts in reading order and rejects any other numbering', () => {
    const random = randomFrom(6);
    let checked = 0;
    for (let i = 0; i < 1000; i += 1) {
      const input = program(randomBody(random, 4));
      const { nodes } = measureProgram(input);
      if (nodes < 2 || nodes > 500) continue;
      expect(problems(input)).toEqual([]);

      const text = JSON.stringify(input);
      const renumber = (change: (id: number) => number): unknown =>
        JSON.parse(text.replace(/"id":(\d+)/g, (_, id) => `"id":${change(Number(id))}`));
      const first = 1 + random(nodes - 1);
      const wrong = {
        swapped: renumber((id) => (id === first ? id + 1 : id === first + 1 ? first : id)),
        repeated: renumber((id) => (id === first + 1 ? first : id)),
        skipped: renumber((id) => (id > first ? id + 1 : id)),
        fromZero: renumber((id) => id - 1),
        backwards: renumber((id) => nodes + 1 - id),
      };
      for (const [change, value] of Object.entries(wrong)) {
        expect(problems(value), `${change}: ${text}`).not.toEqual([]);
      }
      checked += 1;
    }
    expect(checked).toBeGreaterThan(500);
  });
});
