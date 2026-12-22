import type { Cell, Facing, MatchEvent, MatchState } from '@bot-arena/contracts';
import { describe, expect, it } from 'vitest';
import type { Choice } from '../src/interpreter.ts';
import { resolveTurn } from '../src/resolve.ts';
import { freeze, mapWith } from './helpers.ts';

type Place = [x: number, y: number, facing: Facing, health?: number];

const move: Choice = { type: 'move' };
const shoot: Choice = { type: 'shoot' };
const right: Choice = { type: 'turn', direction: 'right' };
const left: Choice = { type: 'turn', direction: 'left' };
const idle: Choice = { type: 'idle', reason: 'script-ended' };

/** One turn on an open field, apart from `walls` and `pickups`. The input can't be changed. */
function resolve(
  [a, choiceA]: [Place, Choice],
  [b, choiceB]: [Place, Choice],
  { walls = [], pickups = [] }: { walls?: Cell[]; pickups?: Cell[] } = {},
) {
  const bot = <Id>(id: Id, [x, y, facing, health = 3]: Place) => ({ id, x, y, facing, health });
  const before: MatchState = freeze({ bots: [bot('A', a), bot('B', b)], pickups });
  const { events, state } = resolveTurn(freeze(mapWith(walls)), before, [choiceA, choiceB]);
  const places = state.bots.map(({ x, y, facing, health }) => [x, y, facing, health]);
  return { events, places, pickups: state.pickups };
}

const failed = (bot: 'A' | 'B', reason: string) => ({ type: 'move-failed', bot, reason });
const moved = (bot: 'A' | 'B', x: number, y: number) => ({ type: 'move', bot, x, y });

describe('a move', () => {
  it.each<[string, [Place, Choice], [Place, Choice], Cell[], object[], [number, number][]]>([
    [
      'fails into a wall',
      [[2, 2, 'east'], move],
      [[9, 9, 'north'], idle],
      [{ x: 3, y: 2 }],
      [failed('A', 'wall'), { ...idle, bot: 'B' }],
      [
        [2, 2],
        [9, 9],
      ],
    ],
    [
      'fails at the north and south edges',
      [[4, 0, 'north'], move],
      [[4, 11, 'south'], move],
      [],
      [failed('A', 'wall'), failed('B', 'wall')],
      [
        [4, 0],
        [4, 11],
      ],
    ],
    [
      'fails at the west and east edges',
      [[0, 5, 'west'], move],
      [[11, 5, 'east'], move],
      [],
      [failed('A', 'wall'), failed('B', 'wall')],
      [
        [0, 5],
        [11, 5],
      ],
    ],
    [
      'fails for both bots into the same cell, head on',
      [[4, 5, 'east'], move],
      [[6, 5, 'west'], move],
      [],
      [failed('A', 'same-cell'), failed('B', 'same-cell')],
      [
        [4, 5],
        [6, 5],
      ],
    ],
    [
      'fails for both bots into the same cell, at a corner',
      [[4, 5, 'east'], move],
      [[5, 4, 'south'], move],
      [],
      [failed('A', 'same-cell'), failed('B', 'same-cell')],
      [
        [4, 5],
        [5, 4],
      ],
    ],
    [
      'fails for a wall first, when both try to enter the same one',
      [[4, 5, 'east'], move],
      [[6, 5, 'west'], move],
      [{ x: 5, y: 5 }],
      [failed('A', 'wall'), failed('B', 'wall')],
      [
        [4, 5],
        [6, 5],
      ],
    ],
    [
      'fails for both bots when they would swap cells',
      [[5, 5, 'south'], move],
      [[5, 6, 'north'], move],
      [],
      [failed('A', 'swap'), failed('B', 'swap')],
      [
        [5, 5],
        [5, 6],
      ],
    ],
    [
      'enters a cell the other bot leaves straight ahead',
      [[4, 5, 'east'], move],
      [[5, 5, 'east'], move],
      [],
      [moved('A', 5, 5), moved('B', 6, 5)],
      [
        [5, 5],
        [6, 5],
      ],
    ],
    [
      'enters a cell the other bot leaves sideways, also when bot B follows',
      [[5, 5, 'north'], move],
      [[4, 5, 'east'], move],
      [],
      [moved('A', 5, 4), moved('B', 5, 5)],
      [
        [5, 4],
        [5, 5],
      ],
    ],
    [
      'fails into a cell the other bot fails to leave',
      [[4, 5, 'east'], move],
      [[5, 5, 'east'], move],
      [{ x: 6, y: 5 }],
      [failed('A', 'occupied'), failed('B', 'wall')],
      [
        [4, 5],
        [5, 5],
      ],
    ],
    [
      'fails into the cell of a bot that turns',
      [[4, 5, 'east'], move],
      [[5, 5, 'west'], right],
      [],
      [{ type: 'turn', bot: 'B', facing: 'north' }, failed('A', 'occupied')],
      [
        [4, 5],
        [5, 5],
      ],
    ],
    [
      'fails into the cell of a bot that idles',
      [[5, 5, 'north'], idle],
      [[4, 5, 'east'], move],
      [],
      [failed('B', 'occupied'), { ...idle, bot: 'A' }],
      [
        [5, 5],
        [4, 5],
      ],
    ],
  ])('%s', (_, a, b, walls, events, cells) => {
    const result = resolve(a, b, { walls });
    expect(result.events).toEqual(events);
    expect(result.places).toEqual([
      [...(cells[0] ?? []), result.places[0]?.[2], 3],
      [...(cells[1] ?? []), result.places[1]?.[2], 3],
    ]);
  });
});

describe('a turn', () => {
  it.each<[Choice, Facing[]]>([
    [right, ['north', 'east', 'south', 'west', 'north']],
    [left, ['north', 'west', 'south', 'east', 'north']],
  ])('rotates 90° in place: %o', (choice, facings) => {
    for (const [index, facing] of facings.slice(0, -1).entries()) {
      const { events, places } = resolve([[3, 3, facing], choice], [[9, 9, 'north'], idle]);
      expect(events[0]).toEqual({ type: 'turn', bot: 'A', facing: facings[index + 1] });
      expect(places[0]).toEqual([3, 3, facings[index + 1], 3]);
    }
  });
});

describe('a shot', () => {
  const shot = (x: number, y: number): MatchEvent => ({ type: 'shot', bot: 'A', x, y });
  const hit = (health: number): MatchEvent => ({ type: 'hit', bot: 'B', health });
  const away: [Place, Choice] = [[11, 11, 'north'], idle];
  const idles = { ...idle, bot: 'B' };

  it('hits a bot 5 cells ahead, but not 6', () => {
    const near = resolve([[2, 4, 'east'], shoot], [[7, 4, 'north'], idle]);
    expect(near.events).toEqual([shot(7, 4), hit(2), idles]);
    expect(near.places[1]).toEqual([7, 4, 'north', 2]);
    const far = resolve([[2, 4, 'east'], shoot], [[8, 4, 'north'], idle]);
    expect(far.events).toEqual([shot(7, 4), idles]);
    expect(far.places[1]).toEqual([8, 4, 'north', 3]);
  });

  it.each<[string, Cell[], [number, number]]>([
    ['in front of the enemy', [{ x: 5, y: 4 }], [4, 4]],
    ['directly ahead of the bot', [{ x: 3, y: 4 }], [2, 4]],
  ])('stops at a wall %s', (_, walls, end) => {
    const { events } = resolve([[2, 4, 'east'], shoot], [[6, 4, 'north'], idle], { walls });
    expect(events).toEqual([shot(...end), idles]);
  });

  it('stops at the edge', () => {
    expect(resolve([[2, 4, 'west'], shoot], away).events).toEqual([shot(0, 4), idles]);
    expect(resolve([[2, 0, 'north'], shoot], away).events).toEqual([shot(2, 0), idles]);
  });

  it('passes over pickups and leaves them there', () => {
    const pickups = [
      { x: 3, y: 4 },
      { x: 4, y: 4 },
    ];
    const over = resolve([[2, 4, 'east'], shoot], [[5, 4, 'north'], idle], { pickups });
    expect(over.events).toEqual([shot(5, 4), hit(2), idles]);
    expect(over.pickups).toEqual(pickups);
    const miss = resolve([[2, 4, 'east'], shoot], away, { pickups });
    expect(miss.events).toEqual([shot(7, 4), idles]);
    expect(miss.pickups).toEqual(pickups);
  });

  it('hits a bot that moves out of the way on the same turn', () => {
    const { events, places } = resolve([[2, 4, 'east'], shoot], [[5, 4, 'north'], move]);
    expect(events).toEqual([shot(5, 4), hit(2), moved('B', 5, 3)]);
    expect(places[1]).toEqual([5, 3, 'north', 2]);
  });

  it('misses a bot that moves into its path on the same turn', () => {
    const { events, places } = resolve([[2, 4, 'east'], shoot], [[5, 5, 'north'], move]);
    expect(events).toEqual([shot(7, 4), moved('B', 5, 4)]);
    expect(places[1]).toEqual([5, 4, 'north', 3]);
  });

  it('lands together with the other bot’s, so both can be destroyed', () => {
    const { events, places } = resolve([[2, 4, 'east', 1], shoot], [[5, 4, 'west', 1], shoot]);
    expect(events).toEqual([
      shot(5, 4),
      { type: 'shot', bot: 'B', x: 2, y: 4 },
      { type: 'hit', bot: 'A', health: 0 },
      hit(0),
    ]);
    expect(places.map((place) => place[3])).toEqual([0, 0]);
  });

  it.each<[string, Choice]>([
    ['move', move],
    ['turn', right],
    ['idle', idle],
  ])('that destroys a bot stops its %s', (_, choice) => {
    const { events, places } = resolve([[2, 4, 'east'], shoot], [[5, 4, 'north', 1], choice]);
    expect(events).toEqual([shot(5, 4), hit(0)]);
    expect(places[1]).toEqual([5, 4, 'north', 0]);
  });
});

describe('a pickup', () => {
  const pickups = [
    { x: 1, y: 1 },
    { x: 3, y: 2 },
    { x: 8, y: 8 },
  ];

  it.each([
    [1, 2],
    [2, 3],
    [3, 3],
  ])('is used up by a bot with %i health, which then has %i', (before, after) => {
    const { events, places, ...rest } = resolve(
      [[2, 2, 'east', before], move],
      [[9, 9, 'north'], idle],
      { pickups },
    );
    expect(events.slice(0, 2)).toEqual([
      moved('A', 3, 2),
      { type: 'pickup', bot: 'A', x: 3, y: 2, health: after },
    ]);
    expect(places[0]).toEqual([3, 2, 'east', after]);
    expect(rest.pickups).toEqual([pickups[0], pickups[2]]);
  });

  it('is taken after a hit on the same turn', () => {
    const { events } = resolve([[2, 2, 'east'], move], [[2, 5, 'north'], shoot], { pickups });
    expect(events).toEqual([
      { type: 'shot', bot: 'B', x: 2, y: 2 },
      { type: 'hit', bot: 'A', health: 2 },
      moved('A', 3, 2),
      { type: 'pickup', bot: 'A', x: 3, y: 2, health: 3 },
    ]);
  });

  it('can be taken by each bot on the same turn', () => {
    const { events, ...rest } = resolve([[2, 2, 'east', 2], move], [[8, 9, 'north', 1], move], {
      pickups,
    });
    expect(events.slice(2)).toEqual([
      { type: 'pickup', bot: 'A', x: 3, y: 2, health: 3 },
      { type: 'pickup', bot: 'B', x: 8, y: 8, health: 2 },
    ]);
    expect(rest.pickups).toEqual([pickups[0]]);
  });

  it('is only taken by moving onto it', () => {
    const under = resolve([[3, 2, 'east', 2], right], [[8, 8, 'south', 2], idle], { pickups });
    expect(under.events.map(({ type }) => type)).toEqual(['turn', 'idle']);
    expect(under.pickups).toEqual(pickups);
  });

  it('stays when both bots fail to enter its cell', () => {
    const result = resolve([[2, 2, 'east', 2], move], [[4, 2, 'west', 2], move], { pickups });
    expect(result.events).toEqual([failed('A', 'same-cell'), failed('B', 'same-cell')]);
    expect(result.pickups).toEqual(pickups);
  });
});
