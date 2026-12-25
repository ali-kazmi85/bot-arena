// The explanations for players, against the rules and the engine that plays by them.
import {
  arena1,
  facingSchema,
  GRID_SIZE,
  MAX_TURNS,
  type ArenaMap,
  type Cell,
  type Facing,
  type MatchState,
} from '@bot-arena/contracts';
import { parseScript, SENSORS } from '@bot-arena/script';
import { describe, expect, it } from 'vitest';
import { playMatch } from '../../../../../packages/engine/src/index.ts';
import { runScript, startOf, type Choice } from '../../../../../packages/engine/src/interpreter.ts';
import { resolveTurn } from '../../../../../packages/engine/src/resolve.ts';
import { radar, scan, type View } from '../../../../../packages/engine/src/sensors.ts';
import { mapWith, randomFrom, times } from '../../../../../packages/engine/test/helpers.ts';
import { energyNote, language, REACH, turnsNote } from './language.ts';

const facings = facingSchema.options;
const entry = (block: string) => {
  const found = language.find((one) => one.block === block);
  if (!found) throw new Error(`Nothing explains “${block}”.`);
  return found;
};
const same = (a: Cell, b: Cell) => a.x === b.x && a.y === b.y;

/** The cell some steps forward and to the right of a bot, worked out without the engine. */
function from({ x, y, facing }: View['bot'], forward: number, right = 0): Cell {
  if (facing === 'north') return { x: x + right, y: y - forward };
  if (facing === 'south') return { x: x - right, y: y + forward };
  if (facing === 'east') return { x: x + forward, y: y + right };
  return { x: x - forward, y: y - right };
}
const isBlocked = ({ walls }: ArenaMap, cell: Cell) =>
  cell.x < 0 ||
  cell.y < 0 ||
  cell.x >= GRID_SIZE ||
  cell.y >= GRID_SIZE ||
  walls.some((wall) => same(wall, cell));

/** Made-up arenas with walls and energy, and both bots often in one line. */
function* views(count: number): Generator<View> {
  const random = randomFrom(134);
  const cell = () => ({ x: random(GRID_SIZE), y: random(GRID_SIZE) });
  while (count > 0) {
    const facing = facings[random(facings.length)] ?? 'north';
    const bot = { ...cell(), facing };
    const enemy = random(2) === 0 ? cell() : from(bot, 1 + random(8));
    const map = mapWith(times(random(30), cell));
    if (same(bot, enemy) || isBlocked(map, bot) || isBlocked(map, enemy)) continue;
    const pickups = times(random(12), cell).filter((one) => !isBlocked(map, one));
    count -= 1;
    yield { map, bot, enemy, pickups };
  }
}

/** The cells that “straight ahead, up to 5 cells, not past a wall” means. */
function seen({ map, bot }: View): Cell[] {
  const cells = times(REACH, (index) => from(bot, index + 1));
  const wall = cells.findIndex((cell) => isBlocked(map, cell));
  return wall === -1 ? cells : cells.slice(0, wall);
}

/** When each sentence about an answer is true. Another wording needs another look here. */
const truths: Record<string, (view: View) => boolean> = {
  'A shot now would hit the other bot.': (view) =>
    seen(view).some((cell) => same(cell, view.enemy)),
  'A wall or the edge of the arena is right in front of your bot.': ({ map, bot }) =>
    isBlocked(map, from(bot, 1)),
  'There is energy to pick up.': (view) =>
    seen(view).some((cell) => view.pickups.some((pickup) => same(pickup, cell))),
  'None of these. A wall can still be 2 or more cells away.': () => true,
  'Mostly in front of your bot.': (view) => sides(view).forward > Math.abs(sides(view).right),
  'Mostly behind your bot.': (view) => -sides(view).forward > Math.abs(sides(view).right),
  'Mostly to your bot’s left.': (view) => -sides(view).right > Math.abs(sides(view).forward),
  'Mostly to your bot’s right.': (view) => sides(view).right > Math.abs(sides(view).forward),
};

/** How far the other bot is in front of a bot, and to its right. */
function sides({ bot, enemy }: View) {
  const reach = times(2 * GRID_SIZE + 1, (index) => index - GRID_SIZE);
  for (const forward of reach)
    for (const right of reach)
      if (same(from(bot, forward, right), enemy)) return { forward, right };
  throw new Error('The other bot is nowhere.');
}

const isTrue = (meaning: string, view: View) => {
  const truth = truths[meaning];
  if (!truth) throw new Error(`Nobody checks “${meaning}”.`);
  return truth(view);
};

describe('what the sensors are said to do', () => {
  it('has every answer that they can return, in the contract’s order', () => {
    const answersOf = (block: string) => entry(block).answers?.map(({ answer }) => answer);
    expect(answersOf('scan is …')).toEqual(SENSORS.scan);
    expect(answersOf('radar is …')).toEqual(SENSORS.radar);
  });

  it('scan gives the first answer in the list that is true', () => {
    expect(entry('scan is …').about).toBe(
      'Looks straight ahead, up to 5 cells, as far as a shot reaches, but not past a wall. Gives the first of these answers that is true:',
    );
    const answers = entry('scan is …').answers ?? [];
    const count: Record<string, number> = {};
    let both = 0;
    for (const view of views(20_000)) {
      const fits = answers.filter(({ meaning }) => isTrue(meaning, view));
      const { result } = scan(view);
      expect(result).toBe(fits[0]?.answer);
      count[result] = (count[result] ?? 0) + 1;
      if (fits.length > 2) both += 1;
    }
    for (const { answer } of answers) expect(count[answer], answer).toBeGreaterThan(500);
    // The other bot and energy at once.
    expect(both).toBeGreaterThan(500);
  });

  it('“empty” can mean a wall from 2 cells away, but not a nearer one', () => {
    const bot = { x: 0, y: 5, facing: 'east' as const };
    const scanWith = (wall: number) =>
      scan({ map: mapWith([from(bot, wall)]), bot, enemy: { x: 11, y: 0 }, pickups: [] }).result;
    expect(times(7, (index) => scanWith(index + 1))).toEqual(['wall', ...times(6, () => 'empty')]);
  });

  it('radar tells the way that the other bot mostly is, through walls and from anywhere', () => {
    const { about, answers = [], after } = entry('radar is …');
    expect(about).toBe(
      'Tells which way the other bot is, at any distance and through walls. It says nothing about energy.',
    );
    expect(after).toBe(
      'If it’s as far to the side as it is in front or behind, the answer is ahead or behind. “ahead” doesn’t mean that a shot would hit. Ask scan for that.',
    );
    const count: Record<string, number> = {};
    let [ties, misses] = [0, 0];
    for (const view of views(20_000)) {
      const result = radar(view);
      count[result] = (count[result] ?? 0) + 1;
      const { forward, right } = sides(view);
      if (Math.abs(forward) === Math.abs(right)) {
        expect(result).toBe(forward > 0 ? 'ahead' : 'behind');
        ties += 1;
      } else {
        const fits = answers.filter(({ meaning }) => isTrue(meaning, view));
        expect(fits.map(({ answer }) => answer)).toEqual([result]);
      }
      if (result === 'ahead' && scan(view).result !== 'enemy') misses += 1;
      expect(radar({ ...view, map: mapWith([]), pickups: [] })).toBe(result);
    }
    for (const { answer } of answers) expect(count[answer], answer).toBeGreaterThan(500);
    expect(Math.min(ties, misses)).toBeGreaterThan(500);
  });
});

const idle: Choice = { type: 'idle', reason: 'script-ended' };

/** One turn of a bot with 2 health, against another with 3, which does nothing if no choice is given. */
function act(
  { map, bot, enemy, pickups }: View,
  choice: Choice,
  other = idle,
  facing: Facing = 'north',
) {
  const state: MatchState = {
    bots: [
      { id: 'A', ...bot, health: 2 },
      { id: 'B', ...enemy, facing, health: 3 },
    ],
    pickups: [...pickups],
  };
  const { events, state: after } = resolveTurn(map, state, [choice, other]);
  return { events, own: after.bots[0], enemy: after.bots[1] };
}

/** Whether the other bot, facing that way, would hit this one. */
const seenFrom = ({ map, bot, enemy }: View, facing: Facing) =>
  seen({ map, bot: { ...enemy, facing }, enemy: bot, pickups: [] }).some((cell) => same(cell, bot));

describe('what the actions are said to do', () => {
  it('a shot goes 5 cells and takes 1 health, and only walls stop it', () => {
    expect(entry('shoot').about).toBe(
      'Shoots straight ahead, up to 5 cells. A hit takes 1 health. Walls stop a shot, energy doesn’t. Shots never run out.',
    );
    let hits = 0;
    for (const view of views(20_000)) {
      const isHit = seen(view).some((cell) => same(cell, view.enemy));
      expect(act(view, { type: 'shoot' }).enemy.health).toBe(isHit ? 2 : 3);
      if (isHit) hits += 1;
    }
    expect(hits).toBeGreaterThan(500);
    const shooter = parseScript('loop { shoot }').program;
    if (!shooter) throw new Error('It has an error.');
    const { log } = playMatch({
      map: arena1,
      seed: '000004',
      scripts: { A: shooter, B: shooter },
    });
    const shots = log.turns.flatMap(({ events }) => events.filter(({ type }) => type === 'shot'));
    expect(log.result.turns).toBe(MAX_TURNS);
    expect(shots).toHaveLength(2 * MAX_TURNS);
  });

  it('a move is one cell forward, unless a wall, the edge or the other bot stops it', () => {
    expect(entry('move').about).toBe(
      'One cell forward. Your bot stays where it is if a wall, the edge of the arena or a bot that doesn’t leave is in the way. It also stays if both bots go to the same cell. The turn is still used.',
    );
    const random = randomFrom(135);
    const others: Choice[] = [
      idle,
      { type: 'move' },
      { type: 'shoot' },
      { type: 'turn', direction: 'left' },
    ];
    const count: Record<string, number> = {};
    for (const view of views(20_000)) {
      const facing = facings[random(facings.length)] ?? 'north';
      const other = others[random(others.length)] ?? idle;
      const { own, enemy, events } = act(view, { type: 'move' }, other, facing);
      const next = from(view.bot, 1);
      const aim = from({ ...view.enemy, facing }, 1);
      const isMoving = other.type === 'move';
      const isEdge = [next.x, next.y].some((at) => at < 0 || at >= GRID_SIZE);
      const [isThere, isLeft] = [same(next, view.enemy), !same(enemy, view.enemy)];
      const happens = {
        edge: isEdge,
        wall: !isEdge && isBlocked(view.map, next),
        'there and stays': isThere && !isMoving,
        'there and can’t leave': isThere && isMoving && isBlocked(view.map, aim),
        // Each wants the other's cell, so neither leaves.
        swap: isThere && isMoving && same(aim, view.bot),
        'same cell': !isBlocked(view.map, next) && isMoving && same(next, aim),
      };
      const stops = Object.entries(happens).flatMap(([name, isSo]) => (isSo ? [name] : []));
      const isFree = stops.length === 0;
      expect({ x: own.x, y: own.y }).toEqual(isFree ? next : { x: view.bot.x, y: view.bot.y });
      expect(events.find(({ type }) => type.startsWith('move'))?.type).toBe(
        isFree ? 'move' : 'move-failed',
      );
      // It's the same in the words of the explanation.
      if (isThere) expect(isFree).toBe(isLeft);
      for (const name of isFree ? [isThere ? 'follow' : 'free'] : stops)
        count[name] = (count[name] ?? 0) + 1;
      // Energy gives 1 health back, and only to a bot that moves onto it.
      const takes = isFree && view.pickups.some((pickup) => same(pickup, next));
      const isHit = other.type === 'shoot' && seenFrom(view, facing);
      expect(own.health).toBe(2 - (isHit ? 1 : 0) + (takes ? 1 : 0));
    }
    const names = ['edge', 'wall', 'there and stays', 'there and can’t leave', 'swap'];
    for (const name of [...names, 'same cell', 'follow', 'free'])
      expect(count[name], name).toBeGreaterThan(20);
  });

  it('a shot hits a bot that scan sees, also if that moves away on the same turn', () => {
    let left = 0;
    for (const view of views(2_000)) {
      if (scan(view).result !== 'enemy') continue;
      // Without energy, which could give the health back.
      const { enemy } = act({ ...view, pickups: [] }, { type: 'shoot' }, { type: 'move' });
      expect(enemy.health).toBe(2);
      if (!same(enemy, view.enemy)) left += 1;
    }
    expect(left).toBeGreaterThan(100);
  });

  it('a turn is a quarter turn on the spot', () => {
    expect(entry('turn left or right')).toMatchObject({
      about: 'A quarter turn to that side, on the spot.',
      inText: 'The other way is “turn right”.',
    });
    for (const facing of facings) {
      const bot = { x: 5, y: 5, facing };
      const view = { map: mapWith([]), bot, enemy: { x: 0, y: 0 }, pickups: [] };
      for (const direction of ['left', 'right'] as const) {
        const { own } = act(view, { type: 'turn', direction });
        expect({ x: own.x, y: own.y }).toEqual({ x: 5, y: 5 });
        // What was one cell to that side is now in front.
        expect(from(own, 1)).toEqual(from(bot, 0, direction === 'left' ? -1 : 1));
      }
    }
  });

  it('actions use a turn and sensors don’t, and energy gives 1 health back up to 3', () => {
    expect(turnsNote).toBe(
      'Moving, turning and shooting each use a turn. Sensors are free. If your bot only asks sensors and never acts, it does nothing that turn. A cell is one square of the arena.',
    );
    expect(energyNote).toBe(
      'Energy gives back 1 health, up to 3. Move onto it to take it. That uses it up, even at full health.',
    );
    const bot = { x: 5, y: 5, facing: 'north' as const };
    const view = { map: mapWith([]), bot, enemy: { x: 0, y: 11 }, pickups: [{ x: 5, y: 4 }] };
    const bots: MatchState['bots'] = [
      { id: 'A', ...bot, health: 3 },
      { id: 'B', ...view.enemy, facing: 'north', health: 3 },
    ];
    const full = resolveTurn(view.map, { bots, pickups: view.pickups }, [{ type: 'move' }, idle]);
    expect(full.state.bots[0].health).toBe(3);
    expect(full.state.pickups).toEqual([]);
    expect(
      choices('if scan is wall { } if radar is left { } if scan is energy { move } shoot', view, 2),
    ).toEqual(['move', 'shoot']);
  });

  it('a bot that only asks sensors does nothing, until an answer leads to an action', () => {
    const bot = { x: 5, y: 5, facing: 'north' as const };
    const view = { map: mapWith([]), bot, enemy: { x: 0, y: 11 }, pickups: [] };
    const waits = 'loop { if scan is enemy { shoot } }';
    expect(choices(waits, view, 3)).toEqual(['idle', 'idle', 'idle']);
    expect(choices(waits, { ...view, enemy: { x: 5, y: 2 } }, 3)).toEqual(times(3, () => 'shoot'));
  });
});

/** What a script does on its first turns, if nothing around it changes. */
function choices(text: string, view: View, turns: number): string[] {
  const { program } = parseScript(text);
  if (!program) throw new Error('It has an error.');
  let position = startOf(program);
  return times(turns, () => {
    const turn = runScript(position, view);
    position = turn.position;
    return turn.choice.type;
  });
}

describe('what “if” and “loop” are said to do', () => {
  const view: View = {
    map: mapWith([]),
    bot: { x: 5, y: 5, facing: 'north' },
    enemy: { x: 5, y: 3 },
    pickups: [],
  };

  it('an “if” does the first part that fits, and “else” only if none did', () => {
    expect(entry('if, else').about).toBe(
      'Does what is inside only if the sensor gives the answer you chose. From the top, only the first part that fits is done. “else” is for when none does.',
    );
    const both = 'if scan is enemy { shoot } else if radar is ahead { move } else { move }';
    expect(choices(both, view, 2)).toEqual(['shoot', 'idle']);
    const second = 'if scan is wall { shoot } else if radar is ahead { move } else { shoot }';
    expect(choices(second, view, 2)).toEqual(['move', 'idle']);
    const none = 'if scan is wall { shoot } else if radar is left { shoot } else { move }';
    expect(choices(none, view, 2)).toEqual(['move', 'idle']);
  });

  it('a “loop” repeats 1 to 99 times, or forever without a number', () => {
    expect(entry('loop')).toMatchObject({
      about: 'Repeats what is inside, 1 to 99 times or forever.',
      inText: 'No number means forever.',
      after: 'When the script ends, your bot stops for good.',
    });
    const isRight = (count: string) => parseScript(`loop ${count} { move }`).errors.length === 0;
    expect(['0', '1', '99', '100', ''].map(isRight)).toEqual([false, true, true, false, true]);
    expect(choices('loop 2 { move } shoot', view, 4)).toEqual(['move', 'move', 'shoot', 'idle']);
    expect(new Set(choices('loop { move }', view, MAX_TURNS))).toEqual(new Set(['move']));
    // Without a loop, or after one that ends, the rest of the match goes on without the bot.
    for (const text of ['move', 'loop 1 { move }']) {
      const [first, ...rest] = choices(text, view, MAX_TURNS);
      expect([first, new Set(rest)]).toEqual(['move', new Set(['idle'])]);
    }
  });
});
