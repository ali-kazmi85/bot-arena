import { arena1, programSchema } from '@bot-arena/contracts';
import type { ArenaMap, Cell, Condition, Program, Statement } from '@bot-arena/contracts';
import { runScript, startOf } from '../src/interpreter.ts';
import type { Choice, Position } from '../src/interpreter.ts';
import type { View } from '../src/sensors.ts';

export const times = <T>(count: number, make: (index: number) => T) =>
  Array.from({ length: count }, (_, index) => make(index));

export const mapWith = (walls: Cell[]): ArenaMap => ({ ...arena1, walls });

/** A repeatable random source (mulberry32). Returns whole numbers from 0 up to `limit`. */
export function randomFrom(seed: number): (limit: number) => number {
  let state = seed;
  return (limit) => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % limit;
  };
}

export const move = (): Statement => ({ id: 0, type: 'move' });
export const shoot = (): Statement => ({ id: 0, type: 'shoot' });
export const turn = (direction: 'left' | 'right'): Statement => ({
  id: 0,
  type: 'turn',
  direction,
});
export const loop = (count: number | null, body: Statement[]): Statement => ({
  id: 0,
  type: 'loop',
  count,
  body,
});

type Test =
  | `scan ${'enemy' | 'wall' | 'energy' | 'empty'}`
  | `radar ${'ahead' | 'behind' | 'left' | 'right'}`;

export const when = (
  branches: [Test, Statement[]][],
  otherwise: Statement[] | null = null,
): Statement => ({
  id: 0,
  type: 'if',
  branches: branches.map(([test, body]) => {
    const [sensor, value] = test.split(' ');
    return { condition: { id: 0, sensor, value } as Condition, body };
  }),
  else: otherwise,
});

/** Freezes a value and everything in it, so that changing any of it throws. */
export function freeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

/** Numbers `body` in reading order. The result has passed the contract and can't be changed. */
export function program(body: Statement[]): Program {
  let id = 0;
  const visit = (statements: Statement[]) => {
    for (const statement of statements) {
      statement.id = id += 1;
      if (statement.type === 'loop') visit(statement.body);
      if (statement.type !== 'if') continue;
      for (const branch of statement.branches) {
        branch.condition.id = id += 1;
        visit(branch.body);
      }
      visit(statement.else ?? []);
    }
  };
  visit(body);
  return freeze(programSchema.parse({ astVersion: 1, body }));
}

/** The PRD's example script. */
export const hunter = program([
  loop(null, [
    when(
      [
        ['scan enemy', [shoot()]],
        ['scan wall', [turn('right'), move()]],
        ['radar left', [turn('left')]],
        ['radar right', [turn('right')]],
        ['radar behind', [turn('right')]],
      ],
      [move()],
    ),
  ]),
]);

/** An open field with the enemy to the bot's right: `scan` is `empty` and `radar` is `right`. */
export const quiet: View = freeze({
  map: mapWith([]),
  bot: { x: 2, y: 6, facing: 'north' },
  enemy: { x: 9, y: 6 },
  pickups: [],
});

const name = (choice: Choice) => {
  if (choice.type === 'idle') return choice.reason;
  return choice.type === 'turn' ? choice.direction : choice.type;
};

/** One turn, as the choice, the nodes that ran and where to continue. */
export function play(position: Position, view: View = quiet) {
  const result = runScript(position, view);
  const nodes = result.steps.map(({ node }) => node);
  return { did: name(result.choice), nodes, steps: result.steps, position: result.position };
}

/** Plays `turns` turns with nothing around, as `[choice, nodes that ran]`. */
export function playTurns(body: Statement[], turns: number) {
  let position = startOf(program(body));
  return times(turns, () => {
    const result = play(position);
    position = result.position;
    return [result.did, result.nodes] as const;
  });
}
