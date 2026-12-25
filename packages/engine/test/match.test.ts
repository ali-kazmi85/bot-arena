import { arena1 } from '@bot-arena/contracts';
import type { ArenaMap, MatchState, Program, Statement } from '@bot-arena/contracts';
import { matchFixtures } from '@bot-arena/contracts/fixtures';
import { describe, expect, it } from 'vitest';
import {
  ENGINE_VERSION,
  ENGINE_VERSIONS,
  isEngineVersion,
  playMatch,
  serializeLog,
} from '../src/index.ts';
import { playFrom, releases } from '../src/match.ts';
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
// They hold every failed move, every way a match ends and both idle reasons. A fixture's log names
// the version that has to play it.
it.each(Object.entries(matchFixtures))('plays the %s fixture exactly', (_, match) => {
  const { log, scripts, traces } = match;
  if (!isEngineVersion(log.engineVersion)) throw new Error('There is no such version.');
  const release = releases[log.engineVersion];
  expect(log.logVersion).toBe(release.logVersion);
  const played = playFrom(arena1, freeze(log.initialState), freeze(scripts), release);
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

/** Bots in opposite corners, where neither sees the other, with energy along the way of each. */
const corners = (healthA: number, healthB: number): MatchState =>
  freeze({
    bots: [
      { id: 'A', x: 0, y: 0, facing: 'south', health: healthA },
      { id: 'B', x: 11, y: 11, facing: 'north', health: healthB },
    ],
    pickups: [1, 2].flatMap((y) => [
      { x: 0, y },
      { x: 11, y: 11 - y },
    ]),
  });
/** Moves so many times and then waits. */
const moves = (count: number): Statement[] => (count > 0 ? [loop(count, [move()])] : []);

describe('energy breaks a tie', () => {
  it.each([
    [3, 3, 1, 0, 'A'],
    [3, 3, 0, 1, 'B'],
    [3, 3, 2, 1, 'A'],
    [3, 3, 1, 2, 'B'],
    // What a pickup restores is part of the health that counts first.
    [2, 3, 1, 0, 'A'],
    [1, 2, 2, 1, 'A'],
  ] as const)(
    'after turn 200, from health %i and %i with %i and %i taken: %s wins',
    (a, b, takenA, takenB, winner) => {
      const { turns, result } = playOpen(corners(a, b), moves(takenA), moves(takenB));
      expect(turns.at(-1)?.state.bots.map(({ health }) => health)).toEqual([3, 3]);
      expect(result).toEqual({ winner, reason: 'turn-limit-energy', turns: 200 });
      expect(turns.at(-1)?.events.at(-1)).toEqual({
        type: 'match-end',
        winner,
        reason: 'turn-limit-energy',
      });
    },
  );

  it.each([0, 1, 2])('but not if both took %i, on any turn', (count) => {
    const { result } = playOpen(corners(3, 3), moves(count), [
      turn('left'),
      turn('right'),
      ...moves(count),
    ]);
    expect(result).toEqual({ winner: null, reason: 'turn-limit', turns: 200 });
  });

  it.each([
    [1, 2, 2, 0, 'A', 3, 2],
    [1, 3, 1, 0, 'B', 2, 3],
  ] as const)(
    'but more health wins first: from %i and %i with %i and %i taken, %s wins',
    (a, b, takenA, takenB, winner, endA, endB) => {
      const { turns, result } = playOpen(corners(a, b), moves(takenA), moves(takenB));
      expect(turns.at(-1)?.state.bots.map(({ health }) => health)).toEqual([endA, endB]);
      expect(result).toEqual({ winner, reason: 'turn-limit', turns: 200 });
    },
  );

  it('with a pickup that is taken on turn 200', () => {
    const wait = [loop(99, [shoot()]), loop(99, [shoot()]), shoot()];
    const { turns, result } = playOpen(corners(3, 3), [], [...wait, move()]);
    expect(turns.at(-1)?.events.map(({ type }) => type)).toEqual([
      'move',
      'pickup',
      'idle',
      'match-end',
    ]);
    expect(result).toEqual({ winner: 'B', reason: 'turn-limit-energy', turns: 200 });
  });

  /** Bot A at the west end of a row and bot B at the east end, with one pickup in front of each. */
  const row = (health: number, pickups: number[]): MatchState => ({
    bots: [
      { id: 'A', x: 2, y: 5, facing: 'east', health },
      { id: 'B', x: 8, y: 5, facing: 'west', health },
    ],
    pickups: pickups.map((x) => ({ x, y: 5 })),
  });

  it.each([
    ['A', [3], 'destroyed-energy'],
    ['B', [7], 'destroyed-energy'],
    [null, [3, 7], 'destroyed'],
    [null, [], 'destroyed'],
  ] as const)(
    'when both are destroyed together: %s wins with energy at %j',
    (winner, at, reason) => {
      // Each takes a step onto its energy, if it's there, and then they shoot until both are gone.
      const script = () => [move(), loop(null, [shoot()])];
      const { turns, result } = playOpen(row(3, [...at]), script(), script());
      expect(turns.at(-1)?.state.bots.map(({ health }) => health)).toEqual([0, 0]);
      expect(result).toEqual({ winner, reason, turns: 4 });
    },
  );

  it('never for the one bot that is destroyed, whatever it took', () => {
    const start = { ...row(1, [3]), bots: row(1, [3]).bots };
    const { result } = playOpen(start, [move(), turn('left')], [move(), shoot(), shoot()]);
    expect(result).toEqual({ winner: 'B', reason: 'destroyed', turns: 3 });
  });

  it('when both are destroyed on turn 200', () => {
    const { bots } = row(1, []);
    const start: MatchState = {
      bots: [bots[0], { ...bots[1], facing: 'east' }],
      pickups: [{ x: 3, y: 5 }],
    };
    // Bot A takes the energy, turns around and around, and shoots once. Bot B turns around too, and
    // shoots on the last two turns.
    const a = [move(), loop(99, [turn('left')]), loop(98, [turn('left')]), turn('right'), shoot()];
    const b = [loop(99, [turn('left')]), loop(99, [turn('left')]), shoot(), shoot()];
    const { turns, result } = playOpen(start, a, b);
    expect(turns.length).toBe(200);
    expect(result).toEqual({ winner: 'A', reason: 'destroyed-energy', turns: 200 });
  });

  it('not with a pickup that both try to enter, which stays', () => {
    const start = row(3, [5]);
    const [a, b] = start.bots;
    const near: MatchState = {
      ...start,
      bots: [
        { ...a, x: 4 },
        { ...b, x: 6 },
      ],
    };
    const { turns, result } = playOpen(near, [move()], [move()]);
    expect(turns[0]?.events.map(({ type }) => type)).toEqual(['move-failed', 'move-failed']);
    expect(turns.at(-1)?.state.pickups).toEqual([{ x: 5, y: 5 }]);
    expect(result).toEqual({ winner: null, reason: 'turn-limit', turns: 200 });
  });

  it('not in version 1.0.0, where equal health is a draw', () => {
    const release = releases['1.0.0'];
    const play = (state: MatchState, a: Statement[], b: Statement[]) =>
      playFrom(mapWith([]), state, { A: program(a), B: program(b) }, release).result;
    expect(play(corners(3, 3), moves(2), [])).toEqual({
      winner: null,
      reason: 'turn-limit',
      turns: 200,
    });
    const script = () => [move(), loop(null, [shoot()])];
    expect(play(row(3, [3]), script(), script())).toEqual({
      winner: null,
      reason: 'destroyed',
      turns: 4,
    });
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
      logVersion: 2,
      engineVersion: '1.1.0',
      mapId: 'arena-1',
      seed: '8f3a2c',
      initialState: setUpMatch(arena1, '8f3a2c'),
    });
    expect(ENGINE_VERSION).toBe('1.1.0');
    expect(turns).toHaveLength(result.turns);
    expect([traces.A.bot, traces.B.bot]).toEqual(['A', 'B']);
  });

  it('plays as any released version, and names it in the log', () => {
    expect(ENGINE_VERSIONS).toEqual(['1.0.0', '1.1.0']);
    const versions = ENGINE_VERSIONS.map((version) => {
      const { log } = playMatch(input, version);
      return [log.logVersion, log.engineVersion];
    });
    expect(versions).toEqual([
      [1, '1.0.0'],
      [2, '1.1.0'],
    ]);
    expect(serializeLog(playMatch(input, ENGINE_VERSION).log)).toBe(
      serializeLog(playMatch(input).log),
    );
    for (const other of ['1.0.1', '2.0.0', '', '1.0.0 ', 'toString', '__proto__']) {
      expect(isEngineVersion(other), other).toBe(false);
    }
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
