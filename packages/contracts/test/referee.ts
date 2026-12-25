import { deepStrictEqual } from 'node:assert/strict';
import type { MatchFixture } from '../fixtures/index.ts';
import { arena1 } from '../src/index.ts';
import type {
  BotId,
  Cell,
  Facing,
  MatchEvent,
  MatchState,
  MoveFailure,
  Program,
  Statement,
  TraceStep,
} from '../src/index.ts';

// Plays a fixture's scripts by RULES.md and fails at the first turn whose events, state or trace
// differ. It only checks fixtures: the fixtures weren't made with it, and the engine isn't
// built from it.

type Bot = MatchState['bots'][number];
type Condition = Extract<Statement, { type: 'if' }>['branches'][number]['condition'];
type Action = 'move' | 'shoot' | 'left' | 'right';
type Script = Generator<{ step: TraceStep; action?: Action }, void>;

const SHOT_RANGE = 5;
const clockwise: Facing[] = ['north', 'east', 'south', 'west'];

const key = ({ x, y }: Cell) => `${x},${y}`;
const walls = new Set(arena1.walls.map(key));
const isWall = (cell: Cell) =>
  Math.min(cell.x, cell.y) < 0 || Math.max(cell.x, cell.y) > 11 || walls.has(key(cell));
const same = (a: Cell, b: Cell) => a.x === b.x && a.y === b.y;
const opposite = ({ x, y }: Cell): Cell => ({ x: 11 - x, y: 11 - y });
const cellOf = ({ x, y }: Cell): Cell => ({ x, y });

function rotate(facing: Facing, quarters: number): Facing {
  return clockwise[(clockwise.indexOf(facing) + quarters) % 4] ?? facing;
}

function next({ x, y }: Cell, facing: Facing): Cell {
  if (facing === 'north') return { x, y: y - 1 };
  if (facing === 'south') return { x, y: y + 1 };
  return facing === 'east' ? { x: x + 1, y } : { x: x - 1, y };
}

/** The open cells ahead of a bot, up to the shot range or the first wall. */
function view(bot: Bot): Cell[] {
  const cells: Cell[] = [];
  let cell = next(bot, bot.facing);
  while (cells.length < SHOT_RANGE && !isWall(cell)) {
    cells.push(cell);
    cell = next(cell, bot.facing);
  }
  return cells;
}

const sees = (bot: Bot, target: Cell) => view(bot).some((cell) => same(cell, target));

/** What a scan returns, and the cell where it stopped. */
function scan(bot: Bot, enemy: Bot, pickups: Cell[]) {
  const cells = view(bot);
  if (sees(bot, enemy)) return { result: 'enemy' as const, ...cellOf(enemy) };
  if (isWall(next(bot, bot.facing))) return { result: 'wall' as const, ...cellOf(bot) };
  const nearest = cells.find((cell) => pickups.some((pickup) => same(pickup, cell)));
  if (nearest) return { result: 'energy' as const, ...nearest };
  return { result: 'empty' as const, ...(cells.at(-1) ?? cellOf(bot)) };
}

function radar(bot: Bot, enemy: Bot) {
  const east = enemy.x - bot.x;
  const south = enemy.y - bot.y;
  const alongX = Math.abs(east) > Math.abs(south);
  const alongY = Math.abs(south) > Math.abs(east);
  const facesX = bot.facing === 'east' || bot.facing === 'west';
  const useX = alongX || (!alongY && facesX);
  const direction: Facing = useX ? (east > 0 ? 'east' : 'west') : south > 0 ? 'south' : 'north';
  const quarters = (clockwise.indexOf(direction) - clockwise.indexOf(bot.facing) + 4) % 4;
  return (['ahead', 'right', 'behind', 'left'] as const)[quarters] ?? 'ahead';
}

/** Yields one step per instruction. `sense` is called when the condition is checked. */
function* run(statements: Statement[], sense: (condition: Condition) => TraceStep): Script {
  for (const statement of statements) {
    const step = { node: statement.id };
    if (statement.type === 'move' || statement.type === 'shoot') {
      yield { step, action: statement.type };
    } else if (statement.type === 'turn') {
      yield { step, action: statement.direction };
    } else if (statement.type === 'loop') {
      yield { step };
      for (let i = 0; statement.count === null || i < statement.count; i += 1) {
        yield { step };
        yield* run(statement.body, sense);
      }
    } else {
      yield { step };
      let chosen = statement.else;
      for (const { condition, body } of statement.branches) {
        const checked = sense(condition);
        yield { step: checked };
        if ('result' in checked && checked.result === condition.value) {
          chosen = body;
          break;
        }
      }
      yield* run(chosen ?? [], sense);
    }
  }
}

/** Runs a script until it chooses an action, ends, or has used 100 instructions. */
function choose(script: Script) {
  const steps: TraceStep[] = [];
  while (steps.length < 100) {
    const { value } = script.next();
    if (!value) return { steps, idle: 'script-ended' as const };
    steps.push(value.step);
    if (value.action) return { steps, action: value.action };
  }
  return { steps, idle: 'instruction-limit' as const };
}

function checkSetup({ bots, pickups }: MatchState) {
  const [a, b] = bots;
  deepStrictEqual(b, { id: 'B', ...opposite(a), facing: rotate(a.facing, 2), health: 3 });
  deepStrictEqual(a.health, 3);
  deepStrictEqual([sees(a, b), sees(b, a)], [false, false], 'a bot starts in the line of fire');
  const [first, firstPartner, second, secondPartner] = pickups;
  deepStrictEqual(
    [firstPartner, secondPartner],
    [first, second].map((p) => p && opposite(p)),
  );
  const used = [a, b, ...pickups];
  deepStrictEqual(new Set(used.map(key)).size, 6, 'two things start in the same cell');
  deepStrictEqual(used.filter(isWall), [], 'something starts on a wall');
}

export function checkMatch({ log, scripts, traces }: MatchFixture) {
  checkSetup(log.initialState);
  let state: MatchState = structuredClone(log.initialState);
  const both = <T>(make: (id: BotId, index: 0 | 1) => T): [T, T] => [make('A', 0), make('B', 1)];
  const start = ({ body }: Program, index: 0 | 1) =>
    run(body, ({ id, sensor }) => {
      const me = state.bots[index];
      const enemy = state.bots[index === 0 ? 1 : 0];
      return sensor === 'scan'
        ? { node: id, sensor, ...scan(me, enemy, state.pickups) }
        : { node: id, sensor, result: radar(me, enemy) };
    });
  const running = both((id, index) => start(scripts[id], index));

  const taken = { A: 0, B: 0 };
  let turn = 0;
  let result: MatchFixture['log']['result'] | undefined;
  while (!result) {
    turn += 1;
    const choices = both((_, index) => choose(running[index]));
    const after = structuredClone(state);
    const { bots } = after;
    const events: MatchEvent[] = [];
    const each = (visit: (bot: Bot, action: Action | undefined, index: 0 | 1) => void) => {
      both((_, index) => {
        visit(bots[index], choices[index].action, index);
      });
    };

    const hits: Bot[] = [];
    each((bot, action, index) => {
      if (action !== 'shoot') return;
      const enemy = bots[index === 0 ? 1 : 0];
      const hit = sees(bot, enemy);
      const reached = hit ? enemy : (view(bot).at(-1) ?? bot);
      events.push({ type: 'shot', bot: bot.id, ...cellOf(reached) });
      if (hit) hits.push(enemy);
    });
    each((bot) => {
      if (!hits.includes(bot)) return;
      bot.health -= 1;
      events.push({ type: 'hit', bot: bot.id, health: bot.health });
    });
    each((bot, action) => {
      if (bot.health === 0 || (action !== 'left' && action !== 'right')) return;
      bot.facing = rotate(bot.facing, action === 'right' ? 1 : 3);
      events.push({ type: 'turn', bot: bot.id, facing: bot.facing });
    });

    const targets = both((_, index) => {
      const bot = bots[index];
      const moves = bot.health > 0 && choices[index].action === 'move';
      return moves ? next(bot, bot.facing) : null;
    });
    const failures = both((_, index): MoveFailure | null => {
      const other = index === 0 ? 1 : 0;
      const [mine, theirs] = [targets[index], targets[other]];
      if (!mine) return null;
      if (isWall(mine)) return 'wall';
      if (theirs && same(mine, theirs)) return 'same-cell';
      if (!same(mine, bots[other])) return null;
      if (theirs && same(theirs, bots[index])) return 'swap';
      return theirs && !isWall(theirs) ? null : 'occupied';
    });
    const entered = new Set<Bot>();
    each((bot, _, index) => {
      const [target, reason] = [targets[index], failures[index]];
      if (reason) {
        events.push({ type: 'move-failed', bot: bot.id, reason });
      } else if (target) {
        Object.assign(bot, target);
        entered.add(bot);
        events.push({ type: 'move', bot: bot.id, ...target });
      }
    });
    each((bot) => {
      if (!entered.has(bot) || !after.pickups.some((pickup) => same(pickup, bot))) return;
      after.pickups = after.pickups.filter((pickup) => !same(pickup, bot));
      bot.health = Math.min(3, bot.health + 1);
      events.push({ type: 'pickup', bot: bot.id, ...cellOf(bot), health: bot.health });
    });
    each((bot, _, index) => {
      const { idle } = choices[index];
      if (idle && bot.health > 0) events.push({ type: 'idle', bot: bot.id, reason: idle });
    });

    const [a, b] = bots.map(({ health }) => health) as [number, number];
    each((bot) => {
      if (events.some((event) => event.type === 'pickup' && event.bot === bot.id))
        taken[bot.id] += 1;
    });
    if (a === 0 || b === 0 || turn === 200) {
      const ending = a === 0 || b === 0 ? 'destroyed' : 'turn-limit';
      const byEnergy = log.logVersion === 2 && a === b && taken.A !== taken.B;
      const [mine, theirs] = byEnergy ? [taken.A, taken.B] : [a, b];
      const winner = mine === theirs ? null : mine > theirs ? 'A' : 'B';
      const reason = byEnergy ? (`${ending}-energy` as const) : ending;
      events.push({ type: 'match-end', winner, reason });
      result = { winner, reason, turns: turn };
    }

    deepStrictEqual(log.turns[turn - 1], { turn, events, state: after }, `log, turn ${turn}`);
    both((id, index) => {
      const expected = { turn, steps: choices[index].steps };
      deepStrictEqual(traces[id].turns[turn - 1], expected, `trace ${id}, turn ${turn}`);
    });
    state = after;
  }
  deepStrictEqual(log.result, result);
  deepStrictEqual(log.turns.length, turn);
  deepStrictEqual([traces.A.bot, traces.B.bot], ['A', 'B']);
  deepStrictEqual([traces.A.turns.length, traces.B.turns.length], [turn, turn]);
}
