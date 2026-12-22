import { arena1 } from '@bot-arena/contracts';
import type { ArenaMap, MatchState, Program, Statement } from '@bot-arena/contracts';
import { matchFixtures } from '@bot-arena/contracts/fixtures';
import { describe, expect, it } from 'vitest';
import { ENGINE_VERSION, playMatch } from '../src/index.ts';
import { playFrom } from '../src/match.ts';
import { setUpMatch } from '../src/setup.ts';
import { freeze, hunter, loop, mapWith, move, program, shoot, turn, when } from './helpers.ts';

const empty = program([]);

/** Bots facing each other 5 cells apart, with no walls or pickups around. */
const faceToFace = (healthA: number, healthB: number): MatchState =>
  freeze({
    bots: [
      { id: 'A', x: 3, y: 5, facing: 'east', health: healthA },
      { id: 'B', x: 8, y: 5, facing: 'west', health: healthB },
    ],
    pickups: [],
  });

const playOpen = (state: MatchState, a: Statement[], b: Statement[]) =>
  playFrom(mapWith([]), state, { A: program(a), B: program(b) });

// The fixtures are whole matches approved with the contracts, and weren't made by the engine.
// They hold every failed move, mutual destruction, both turn-limit endings and both idle reasons.
it.each(Object.entries(matchFixtures))('plays the %s fixture exactly', (_, match) => {
  const { log, scripts, traces } = match;
  const played = playFrom(arena1, freeze(log.initialState), freeze(scripts));
  expect(played).toEqual({ turns: log.turns, result: log.result, traces });
});

describe('a match ends', () => {
  it('in a draw when both bots are destroyed on the same turn', () => {
    const { turns, result } = playOpen(faceToFace(1, 1), [shoot()], [shoot()]);
    expect(result).toEqual({ winner: null, reason: 'destroyed', turns: 1 });
    expect(turns[0]?.events.at(-1)).toEqual({
      type: 'match-end',
      winner: null,
      reason: 'destroyed',
    });
  });

  it.each([
    [3, 1, 'A'],
    [1, 3, 'B'],
  ] as const)('when one bot is destroyed: health %i and %i', (a, b, winner) => {
    const { result } = playOpen(faceToFace(a, b), [shoot()], [shoot()]);
    expect(result).toEqual({ winner, reason: 'destroyed', turns: 1 });
  });

  it.each([
    [3, 2, 'A'],
    [1, 2, 'B'],
    [3, 3, null],
    [1, 1, null],
  ] as const)('after turn 200 with health %i and %i: %s wins', (a, b, winner) => {
    const { turns, result, traces } = playOpen(faceToFace(a, b), [], []);
    expect(result).toEqual({ winner, reason: 'turn-limit', turns: 200 });
    expect(turns).toHaveLength(200);
    expect(traces.A.turns).toHaveLength(200);
    expect(turns.at(-1)?.events.at(-1)).toEqual({
      type: 'match-end',
      winner,
      reason: 'turn-limit',
    });
  });

  it('as destroyed when that happens on turn 200', () => {
    // 98 turns in the first loop, 99 in the second and 2 more, then the shot.
    const wait = [loop(98, [turn('left')]), loop(99, [turn('left')]), turn('left'), turn('left')];
    const start = faceToFace(3, 1);
    // 199 left turns come to one right turn, which leaves the bot facing the other one.
    const [a, b] = start.bots;
    const turned: MatchState = { ...start, bots: [{ ...a, facing: 'north' }, b] };
    const lastTurn = playOpen(turned, [...wait, shoot()], []);
    expect(lastTurn.result.turns).toBe(200);
    expect(lastTurn.turns.at(-1)?.events[0]).toMatchObject({ type: 'shot', bot: 'A' });
    expect(lastTurn.result).toEqual({ winner: 'A', reason: 'destroyed', turns: 200 });
  });
});

// The rules let the instruction limit fall between a scan and its shot. The bot then fires a turn
// later at what it saw before, so "shoot when scan returns enemy" only always hits within a turn.
it('can miss when the instruction limit splits a scan from its shot', () => {
  // The loop and its 97 iterations are 98 instructions, the `if` is one and the scan is the last.
  const slow = [loop(97, []), when([['scan enemy', [shoot()]]])];
  const [a, b] = faceToFace(3, 3).bots;
  const start: MatchState = { bots: [a, { ...b, facing: 'north' }], pickups: [] };
  const { turns, traces } = playOpen(start, slow, [move()]);
  expect(traces.A.turns[0]?.steps.at(-1)).toMatchObject({ sensor: 'scan', result: 'enemy' });
  expect(turns[0]?.events).toContainEqual({ type: 'idle', bot: 'A', reason: 'instruction-limit' });
  expect(turns[1]?.events.map(({ type }) => type)).toEqual(['shot', 'idle']);
  expect(turns[1]?.state.bots[1].health).toBe(3);
});

describe('playMatch', () => {
  const input = freeze({ map: arena1, seed: '8f3a2c', scripts: { A: hunter, B: empty } });

  it('records what went in and starts from the seed’s setup', () => {
    const { log, traces } = playMatch(input);
    const { turns, result, ...start } = log;
    expect(start).toEqual({
      logVersion: 1,
      engineVersion: '1.0.0',
      mapId: 'arena-1',
      seed: '8f3a2c',
      initialState: setUpMatch(arena1, '8f3a2c'),
    });
    expect(ENGINE_VERSION).toBe('1.0.0');
    expect(turns).toHaveLength(result.turns);
    expect([traces.A.bot, traces.B.bot]).toEqual(['A', 'B']);
  });

  it('gives each bot a trace of its own script only', () => {
    const { traces } = playMatch(input);
    expect(traces.A.turns.every(({ steps }) => steps.length > 0)).toBe(true);
    expect(traces.B.turns.every(({ steps }) => steps.length === 0)).toBe(true);
    const swapped = playMatch({ ...input, scripts: { A: empty, B: hunter } }).traces;
    expect(swapped.A.turns).toEqual(traces.B.turns);
  });

  it('shares nothing between the turns it returns, so changing one leaves the rest alone', () => {
    const { log } = playMatch(input);
    const second = JSON.stringify(log.turns[1]);
    const first = log.turns[0];
    log.initialState.bots[0].x = 99;
    log.initialState.pickups.length = 0;
    if (first) {
      first.state.bots[0].x = 99;
      for (const pickup of first.state.pickups) pickup.x = 99;
    }
    expect(JSON.stringify(log.turns[1])).toBe(second);
  });

  const wrong = (value: unknown) => value as Program;
  it.each<[string, Partial<Record<'map' | 'seed' | 'A' | 'B', unknown>>]>([
    ['a script that is missing', { A: undefined }],
    ['a script that is text', { B: 'loop { move }' }],
    ['a script from another version', { A: { astVersion: 2, body: [] } }],
    ['a script with an extra field', { B: { astVersion: 1, body: [], name: 'x' } }],
    ['node IDs out of order', { A: { astVersion: 1, body: [{ id: 2, type: 'move' }] } }],
    ['an unknown statement', { B: { astVersion: 1, body: [{ id: 1, type: 'jump' }] } }],
    [
      'a loop that repeats 0 times',
      { A: { astVersion: 1, body: [{ id: 1, type: 'loop', count: 0, body: [] }] } },
    ],
    [
      'a loop that repeats 1.5 times',
      { A: { astVersion: 1, body: [{ id: 1, type: 'loop', count: 1.5, body: [] }] } },
    ],
    [
      'more than 500 nodes',
      {
        B: {
          astVersion: 1,
          body: Array.from({ length: 501 }, (_, index) => ({ id: index + 1, type: 'move' })),
        },
      },
    ],
    ['a seed that is missing', { seed: undefined }],
    ['a seed in capitals', { seed: '8F3A2C' }],
    ['a seed that is too long', { seed: '8f3a2c0' }],
    ['a seed that is not ASCII', { seed: '８f3a2c' }],
    ['a map that is missing', { map: null }],
    ['an unknown map', { map: { ...arena1, id: 'arena-2' } }],
    ['a map with a wall outside the grid', { map: mapWith([{ x: 12, y: 0 }]) }],
  ])('refuses %s', (_, change) => {
    const changed = { map: arena1, seed: '8f3a2c', A: empty, B: empty, ...change };
    expect(() =>
      playMatch({
        map: changed.map as ArenaMap,
        seed: changed.seed as string,
        scripts: { A: wrong(changed.A), B: wrong(changed.B) },
      }),
    ).toThrow();
  });

  it('plays the largest scripts, on every instruction of all 200 turns', () => {
    const largest = program([
      loop(
        null,
        Array.from({ length: 499 }, () => loop(null, [])),
      ),
    ]);
    const { log, traces } = playMatch({ ...input, scripts: { A: largest, B: largest } });
    expect(log.result).toEqual({ winner: null, reason: 'turn-limit', turns: 200 });
    expect(traces.A.turns.every(({ steps }) => steps.length === 100)).toBe(true);
  });
});
