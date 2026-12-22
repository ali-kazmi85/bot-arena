import {
  MAX_INSTRUCTIONS,
  MAX_LEVELS,
  MAX_LOOP_COUNT,
  MAX_NODES,
  MAX_TURNS,
  measureProgram,
  traceSchema,
} from '@bot-arena/contracts';
import type { Program, Statement, TraceStep } from '@bot-arena/contracts';
import { describe, expect, it } from 'vitest';
import { runScript, startOf } from '../src/interpreter.ts';
import { radar, scan } from '../src/sensors.ts';
import type { View } from '../src/sensors.ts';
import {
  freeze,
  loop,
  mapWith,
  move,
  play,
  playTurns,
  program,
  quiet,
  randomFrom,
  shoot,
  times,
  turn,
  when,
} from './helpers.ts';

const ended = ['script-ended', []];

describe('the next turn continues after the last action', () => {
  it('in a plain list, with each action and its direction', () => {
    expect(playTurns([move(), shoot(), turn('left'), turn('right')], 5)).toEqual([
      ['move', [1]],
      ['shoot', [2]],
      ['left', [3]],
      ['right', [4]],
      ended,
    ]);
  });

  it('inside nested counted loops', () => {
    // loop 2 { move  loop 2 { shoot  loop 2 { turn left } }  turn right }  move
    const inner = loop(2, [shoot(), loop(2, [turn('left')])]);
    const restOfPass = [
      ['shoot', [3, 3, 4]],
      ['left', [5, 5, 6]],
      ['left', [5, 6]],
      ['shoot', [3, 4]],
      ['left', [5, 5, 6]],
      ['left', [5, 6]],
      ['right', [7]],
    ];
    expect(playTurns([loop(2, [move(), inner, turn('right')]), move()], 19)).toEqual([
      ['move', [1, 1, 2]],
      ...restOfPass,
      ['move', [1, 2]],
      ...restOfPass,
      ['move', [8]],
      ended,
      ended,
    ]);
  });

  it('inside an endless loop', () => {
    expect(playTurns([loop(null, [move(), shoot()])], 5)).toEqual([
      ['move', [1, 1, 2]],
      ['shoot', [3]],
      ['move', [1, 2]],
      ['shoot', [3]],
      ['move', [1, 2]],
    ]);
  });

  it('inside a branch, without checking the condition again', () => {
    const body = [when([['radar right', [move(), shoot()]]], [turn('left')]), turn('right')];
    expect(playTurns(body, 4)).toEqual([
      ['move', [1, 2, 3]],
      ['shoot', [4]],
      ['right', [6]],
      ended,
    ]);
  });

  it('inside an else', () => {
    const body = [when([['radar left', [turn('left')]]], [move(), shoot()]), turn('right')];
    expect(playTurns(body, 4)).toEqual([
      ['move', [1, 2, 4]],
      ['shoot', [5]],
      ['right', [6]],
      ended,
    ]);
  });
});

describe('if', () => {
  it('stops checking at the first match', () => {
    const body = [
      when(
        [
          ['scan enemy', [move()]],
          ['radar right', [shoot()]],
          ['scan empty', [turn('left')]],
        ],
        [turn('right')],
      ),
    ];
    expect(playTurns(body, 2)).toEqual([['shoot', [1, 2, 4, 5]], ended]);
  });

  it.each([
    ['no else', null],
    ['an empty else', []],
  ])('goes on after it with no match and %s', (_, otherwise) => {
    expect(playTurns([when([['scan enemy', [move()]]], otherwise), shoot()], 2)).toEqual([
      ['shoot', [1, 2, 4]],
      ended,
    ]);
  });

  it('goes on after it when the matching body is empty', () => {
    expect(playTurns([when([['scan empty', []]], [move()]), shoot()], 1)).toEqual([
      ['shoot', [1, 2, 4]],
    ]);
  });
});

describe('the end of a script', () => {
  it.each<[string, Statement[], number[]]>([
    ['an empty script', [], []],
    ['a loop that finishes', [loop(3, [])], [1, 1, 1, 1]],
    ['an if with no match', [when([['scan enemy', [move()]]])], [1, 2]],
  ])('%s idles for the rest of the match', (_, body, nodes) => {
    const [first, ...rest] = playTurns(body, MAX_TURNS);
    expect(first).toEqual(['script-ended', nodes]);
    expect(rest).toEqual(times(MAX_TURNS - 1, () => ended));
  });

  it('after an action, idles for the rest of the match', () => {
    const [first, ...rest] = playTurns([loop(1, [loop(1, [move()])])], MAX_TURNS);
    expect(first).toEqual(['move', [1, 1, 2, 2, 3]]);
    expect(rest).toEqual(times(MAX_TURNS - 1, () => ended));
  });
});

describe('the instruction limit', () => {
  /** Uses up `count` instructions: the loop, then its empty iterations. */
  const pad = (count: number) => loop(count - 1, []);

  // What follows the padding: its nodes in the order they run, with 1 for the padding itself.
  // In all of them, the last node is an action.
  const kinds: [string, Statement[], number[]][] = [
    ['an action', [move()], [2]],
    [
      'an if, its conditions and a body',
      [
        when([
          ['scan enemy', []],
          ['radar right', [move()]],
        ]),
      ],
      [2, 3, 4, 5],
    ],
    [
      'scan conditions that fail',
      [
        when(
          [
            ['scan enemy', []],
            ['scan wall', []],
            ['scan energy', []],
          ],
          [move()],
        ),
      ],
      [2, 3, 4, 5, 6],
    ],
    [
      'radar conditions that fail',
      [
        when([
          ['radar ahead', []],
          ['radar left', []],
        ]),
        move(),
      ],
      [2, 3, 4, 5],
    ],
    ['a counted loop and its iterations', [loop(3, []), move()], [2, 2, 2, 2, 3]],
    ['an endless loop and its iteration', [loop(null, [move()])], [2, 2, 3]],
    ['nested loops', [loop(2, [loop(1, [])]), move()], [2, 2, 3, 3, 2, 3, 3, 4]],
  ];

  describe.each(kinds)('with %s', (_, body, after) => {
    // Every offset, so that each node is in turn the 99th, 100th and 101st instruction.
    it.each(times(after.length + 2, (index) => index))(
      'after all but %i of the first 100 instructions',
      (early) => {
        const used = MAX_INSTRUCTIONS - early;
        const all = [...times(used, () => 1), ...after];
        const [first, second] = playTurns([pad(used), ...body], 2);
        const fits = all.length <= MAX_INSTRUCTIONS;
        expect(first?.[1]).toEqual(all.slice(0, MAX_INSTRUCTIONS));
        if (fits) {
          expect(first?.[0]).toBe('move');
        } else {
          expect(first?.[0]).toBe('instruction-limit');
          expect(second).toEqual(['move', all.slice(MAX_INSTRUCTIONS)]);
        }
      },
    );
  });

  it.each([
    [99, 'script-ended'],
    [100, 'instruction-limit'],
  ])('a script that ends after %i instructions idles with %s', (count, reason) => {
    expect(playTurns([pad(count)], 3)).toEqual([[reason, times(count, () => 1)], ended, ended]);
  });

  it('a script that ends after 101 instructions runs the last one on the next turn', () => {
    expect(playTurns([pad(99), when([['scan enemy', []]])], 3)).toEqual([
      ['instruction-limit', [...times(99, () => 1), 2]],
      ['script-ended', [3]],
      ended,
    ]);
  });

  it('reads the new state when a condition is checked on the next turn', () => {
    const script = program([pad(99), when([['scan enemy', [shoot()]]], [move()])]);
    const first = play(startOf(script));
    expect([first.did, first.nodes.at(-1)]).toEqual(['instruction-limit', 2]);
    const second = play(first.position, { ...quiet, enemy: { x: 2, y: 4 } });
    expect([second.did, second.nodes]).toEqual(['shoot', [3, 4]]);
  });

  it('counts again from zero on the next turn', () => {
    const turns = playTurns([loop(null, [])], MAX_TURNS);
    expect(turns).toEqual(
      times(MAX_TURNS, () => ['instruction-limit', times(MAX_INSTRUCTIONS, () => 1)]),
    );
  });
});

describe('the largest scripts', () => {
  const finish = (body: Statement[]) => {
    const script = program(body);
    const outcomes = [];
    let position = startOf(script);
    for (let count = 0; count < MAX_TURNS; count += 1) {
      const result = play(position);
      position = result.position;
      outcomes.push(result);
    }
    return { size: measureProgram(script), outcomes };
  };

  it('run 10 endless loops inside each other', () => {
    let body: Statement[] = [];
    for (let level = 0; level < MAX_LEVELS; level += 1) body = [loop(null, body)];
    const { size, outcomes } = finish(body);
    expect(size).toEqual({ nodes: 10, levels: MAX_LEVELS });
    // Each loop runs once and starts once. Then the innermost one never ends.
    const entered = times(20, (index) => (index - (index % 2)) / 2 + 1);
    expect(outcomes[0]?.nodes).toEqual([...entered, ...times(80, () => 10)]);
    expect(outcomes.at(-1)?.nodes).toEqual(times(100, () => 10));
  });

  it('run 10 counted loops of 99 inside each other', () => {
    let body = [move()];
    for (let level = 0; level < MAX_LEVELS; level += 1) body = [loop(MAX_LOOP_COUNT, body)];
    const { outcomes } = finish(body);
    expect(outcomes.every(({ did }) => did === 'move')).toBe(true);
    // The innermost loop ends after 99 moves, and the one around it starts its next iteration.
    expect(outcomes[98]?.nodes).toEqual([10, 11]);
    expect(outcomes[99]?.nodes).toEqual([9, 10, 10, 11]);
  });

  it('leave 10 levels at once', () => {
    let body = [move()];
    for (let level = 0; level < MAX_LEVELS; level += 1) {
      body = [level % 2 ? loop(1, body) : when([['scan empty', body]])];
    }
    expect(playTurns([...body, shoot()], 3)).toEqual([
      ['move', [1, 1, 2, 3, 4, 4, 5, 6, 7, 7, 8, 9, 10, 10, 11, 12, 13, 13, 14, 15, 16]],
      ['shoot', [17]],
      ended,
    ]);
  });

  it('check 499 conditions in one if', () => {
    const { size, outcomes } = finish([when(times(MAX_NODES - 1, () => ['scan enemy', []]))]);
    expect(size.nodes).toBe(MAX_NODES);
    const limits = outcomes.slice(0, 6).map(({ did, nodes }) => [did, nodes.length]);
    expect(limits).toEqual([...times(5, () => ['instruction-limit', 100]), ['script-ended', 0]]);
    expect(outcomes.flatMap(({ nodes }) => nodes)).toEqual(times(MAX_NODES, (index) => index + 1));
  });

  it('run 500 actions in a row', () => {
    const { outcomes } = finish(times(MAX_NODES, move));
    expect(outcomes.map(({ nodes }) => nodes)).toEqual(times(MAX_TURNS, (index) => [index + 1]));
  });
});

describe('bots that share a script', () => {
  const script = () =>
    program([loop(3, [move(), when([['scan enemy', [shoot(), turn('left')]]], [turn('right')])])]);
  const facingEnemy: View = { ...quiet, enemy: { x: 2, y: 4 } };

  it('keep their own positions', () => {
    const shared = script();
    const alone = (view: View) => {
      let position = startOf(shared);
      return times(12, () => {
        const result = play(position, view);
        position = result.position;
        return [result.did, result.steps];
      });
    };
    const expected = [alone(quiet), alone(facingEnemy)];
    expect(expected[0]).not.toEqual(expected[1]);

    let positions = [startOf(shared), startOf(shared)] as const;
    const together: unknown[][] = [[], []];
    for (let count = 0; count < 12; count += 1) {
      const a = play(positions[0], quiet);
      const b = play(positions[1], facingEnemy);
      together[0]?.push([a.did, a.steps]);
      together[1]?.push([b.did, b.steps]);
      positions = [a.position, b.position];
    }
    expect(together).toEqual(expected);
  });

  it('can run again from any saved position', () => {
    let position = startOf(script());
    for (let count = 0; count < 12; count += 1) {
      const first = play(position);
      play(first.position, facingEnemy);
      expect(play(position)).toEqual(first);
      position = first.position;
    }
  });
});

describe('the trace', () => {
  it('has the result of each sensor, and the cell where a scan stopped', () => {
    const script = program([
      when([
        ['scan wall', []],
        ['radar behind', []],
        ['scan energy', [move()]],
      ]),
    ]);
    const view = freeze({ ...quiet, pickups: [{ x: 2, y: 3 }] });
    const sensor = { sensor: 'scan', result: 'energy', x: 2, y: 3 };
    expect(play(startOf(script), view).steps).toEqual([
      { node: 1 },
      { node: 2, ...sensor },
      { node: 3, sensor: 'radar', result: 'right' },
      { node: 4, ...sensor },
      { node: 5 },
    ]);
  });

  it('does not share its cells with the state', () => {
    const enemy = { x: 2, y: 4 };
    const { steps } = play(startOf(program([when([['scan enemy', []]])])), { ...quiet, enemy });
    enemy.y = 5;
    expect(steps[1]).toEqual({ node: 2, sensor: 'scan', result: 'enemy', x: 2, y: 4 });
  });

  it('stays out of the choice, which becomes a public event', () => {
    const choices = playChoices(program([move(), shoot(), turn('left')]));
    expect(choices).toEqual([
      { type: 'move' },
      { type: 'shoot' },
      { type: 'turn', direction: 'left' },
      { type: 'idle', reason: 'script-ended' },
    ]);
  });
});

function playChoices(script: Program) {
  let position = startOf(script);
  return times(4, () => {
    const result = runScript(position, quiet);
    position = result.position;
    return result.choice;
  });
}

/** The same rules written as a recursive walk: every instruction, and the action if it is one. */
function* walk(statements: Statement[], view: () => View): Generator<[TraceStep, string?], void> {
  for (const statement of statements) {
    const node = statement.id;
    if (statement.type === 'if') {
      yield [{ node }];
      let chosen = statement.else ?? [];
      for (const { condition, body } of statement.branches) {
        const { id, sensor, value } = condition;
        const step =
          sensor === 'scan'
            ? { node: id, sensor, ...scan(view()) }
            : { node: id, sensor, result: radar(view()) };
        yield [step];
        if (step.result !== value) continue;
        chosen = body;
        break;
      }
      yield* walk(chosen, view);
    } else if (statement.type === 'loop') {
      yield [{ node }];
      for (let i = 0; statement.count === null || i < statement.count; i += 1) {
        yield [{ node }];
        yield* walk(statement.body, view);
      }
    } else {
      yield [{ node }, statement.type === 'turn' ? statement.direction : statement.type];
    }
  }
}

describe('2,000 generated scripts', () => {
  const random = randomFrom(2026);
  const tests = [
    'scan enemy',
    'scan wall',
    'scan energy',
    'scan empty',
    'radar ahead',
    'radar behind',
    'radar left',
    'radar right',
  ] as const;

  function randomBody(depth: number, budget: { nodes: number }): Statement[] {
    const body: Statement[] = [];
    for (let left = random(5); left > 0 && budget.nodes > 0; left -= 1) {
      budget.nodes -= 1;
      const kind = random(depth > 0 ? 8 : 3);
      if (kind === 0) body.push(move());
      else if (kind === 1) body.push(shoot());
      else if (kind === 2) body.push(turn(random(2) ? 'left' : 'right'));
      else if (kind < 6) {
        const count = [null, 1, 2, 1 + random(MAX_LOOP_COUNT)][random(4)] ?? null;
        body.push(loop(count, randomBody(depth - 1, budget)));
      } else {
        const branches = times(1 + random(4), () => {
          budget.nodes -= 1;
          const test = tests[random(tests.length)] ?? 'scan enemy';
          return [test, randomBody(depth - 1, budget)] as [typeof test, Statement[]];
        });
        body.push(when(branches, random(2) ? randomBody(depth - 1, budget) : null));
      }
    }
    return body;
  }

  const cell = () => ({ x: random(12), y: random(12) });
  const randomView = (): View => ({
    map: mapWith([]),
    bot: { ...cell(), facing: (['north', 'east', 'south', 'west'] as const)[random(4)] ?? 'north' },
    enemy: cell(),
    pickups: times(random(5), cell),
  });

  it('run exactly as the rules say, and every trace validates', () => {
    const seen = { action: 0, 'instruction-limit': 0, 'script-ended': 0 };
    for (let count = 0; count < 2000; count += 1) {
      // The contract checks every script, so none of them is over a limit.
      const script = program(randomBody(1 + random(MAX_LEVELS), { nodes: 450 }));
      let view = randomView();
      const expected = walk(script.body, () => view);
      let position = startOf(script);
      const turns = times(30, (index) => {
        view = randomView();
        const steps: TraceStep[] = [];
        let did = 'instruction-limit';
        while (steps.length < 100) {
          const { value } = expected.next();
          if (value) steps.push(value[0]);
          did = value ? (value[1] ?? did) : 'script-ended';
          if (did !== 'instruction-limit') break;
        }
        const actual = play(position, view);
        position = actual.position;
        expect([actual.did, actual.steps]).toEqual([did, steps]);
        seen[did === 'instruction-limit' || did === 'script-ended' ? did : 'action'] += 1;
        return { turn: index + 1, steps: actual.steps };
      });
      traceSchema.parse({ traceVersion: 1, bot: 'A', turns });
    }
    expect(Math.min(...Object.values(seen))).toBeGreaterThan(1000);
  });
});
