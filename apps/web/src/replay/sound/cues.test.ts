import type { BotId, EndReason, EventLog } from '@bot-arena/contracts';
import { playMatch } from '@bot-arena/engine';
import { describe, expect, it } from 'vitest';
import { matchFixtures } from '../../../../../packages/contracts/fixtures/index.ts';
import { generatedMatches } from '../../../../../packages/engine/test/generated.ts';
import { accountOf, plainText } from '../account.ts';
import { fakePage } from '../fakePage.ts';
import { pacesOf } from '../pace.ts';
import { pictureOf } from '../picture.ts';
import { Playback, SPEEDS, type Speed } from '../playback.ts';
import { at, testLog } from '../testMatch.ts';
import { turnView } from '../turnView.ts';
import { phaseIn } from '../viewer.ts';
import { followCues, type SoundName } from './cues.ts';

interface Options {
  you?: BotId | undefined;
  speed?: Speed;
  isStill?: boolean;
  /** Whether to play through quiet parts quickly. */
  skims?: boolean;
}

/** A replay that lists what is to be heard, and what is drawn at that moment. */
function watch(
  log: EventLog,
  { you = 'A', speed = 1, isStill = false, skims = false }: Options = {},
) {
  const page = fakePage();
  const paces = skims ? pacesOf(log) : [];
  const playback = new Playback(log.turns.length, page.page, { paces });
  playback.setSpeed(speed);
  const heard: { name: SoundName; turn: number; progress: number; drawn: string[] }[] = [];
  const calls: string[] = [];
  const player = {
    start: () => calls.push('start'),
    stop: () => calls.push('stop'),
    play: (name: SoundName) => {
      const { turn, progress } = playback;
      const phase = phaseIn(playback, isStill);
      const view = turnView({ log, traces: {} }, turn);
      const { effects, pickups } = pictureOf(view, phase);
      // Before a turn has begun, a beam has no length yet.
      const visible = effects.filter((effect) => effect.type !== 'shot' || effect.length > 0);
      const drawn: string[] = visible.map(({ type }) => type);
      // The gem goes a moment before it's seen to rise.
      if (pickups.length < view.before.pickups.length) drawn.push('pickup');
      calls.push(name);
      heard.push({ name, turn, progress, drawn });
    },
  };
  const follow = () => followCues(playback, log, you, () => isStill, player);
  return { ...page, playback, heard, calls, follow, end: follow() };
}
type Watched = ReturnType<typeof watch>;
/** Plays until it stops, or until it has come to a place. */
function play({ playback, frame }: Watched, ms = 10, until = () => false) {
  if (!playback.isPlaying) playback.play();
  while (playback.isPlaying && !until()) frame(ms);
}
const names = ({ heard }: Pick<Watched, 'heard'>) => heard.map(({ name }) => name);

const energy = [
  { x: 6, y: 7 },
  { x: 0, y: 0 },
  { x: 11, y: 0 },
  { x: 0, y: 11 },
];
/** Every kind of event: two shots and two hits at once, a hit with a pickup, and failed moves. */
const busy = testLog(
  { A: at(3, 6, 'east'), B: at(6, 6, 'west'), pickups: energy },
  [
    {
      events: [
        { type: 'shot', bot: 'A', x: 6, y: 6 },
        { type: 'shot', bot: 'B', x: 3, y: 6 },
        { type: 'hit', bot: 'A', health: 2 },
        { type: 'hit', bot: 'B', health: 2 },
      ],
    },
    { events: [{ type: 'turn', bot: 'B', facing: 'south' }], B: at(6, 6, 'south') },
    {
      events: [
        { type: 'shot', bot: 'A', x: 6, y: 6 },
        { type: 'hit', bot: 'B', health: 1 },
        { type: 'move', bot: 'B', x: 6, y: 7 },
        { type: 'pickup', bot: 'B', x: 6, y: 7, health: 2 },
      ],
      B: at(6, 7, 'south', 2),
      pickups: energy.slice(1),
    },
    {
      events: [
        { type: 'move-failed', bot: 'A', reason: 'wall' },
        { type: 'move-failed', bot: 'B', reason: 'wall' },
      ],
    },
    { events: [{ type: 'move', bot: 'A', x: 4, y: 6 }], A: at(4, 6, 'east') },
  ],
  { winner: 'A', reason: 'destroyed' },
);

it('plays each event when it’s shown, in order, and nothing for moves and turns', () => {
  const replay = watch(busy);
  play(replay);
  const { heard } = replay;
  expect(heard.map(({ name, turn }) => [turn, name])).toEqual([
    [1, 'shot'],
    [1, 'hit'],
    [3, 'shot'],
    [3, 'hit'],
    [3, 'pickup'],
    [4, 'move-failed'],
    [5, 'win'],
  ]);
  // A frame is 0.0125 of a turn.
  const place = (index: number) => heard[index]?.progress ?? NaN;
  for (const shot of [0, 2]) expect(place(shot)).toBeLessThan(0.03);
  for (const hit of [1, 3]) expect(Math.abs(place(hit) - 0.3)).toBeLessThan(0.014);
  expect(Math.abs(place(4) - 0.5)).toBeLessThan(0.014);
  expect(place(5)).toBeLessThan(0.014);
  expect(place(6)).toBe(1);
});

it('at 2x and 4x, shots and hits are there from the start of the turn', () => {
  for (const speed of [2, 4] as const) {
    const replay = watch(busy, { speed });
    play(replay);
    expect(names(replay)).toEqual([
      ...['shot', 'hit', 'shot', 'hit', 'pickup', 'move-failed', 'win'],
    ]);
    // On the first frame, which is 10 ms at most.
    for (const { name, progress } of replay.heard.slice(0, 4)) {
      expect(progress, name).toBeLessThan(0.051);
    }
  }
});

it('with reduced motion, everything in a turn comes at its start, but the end waits', () => {
  const replay = watch(busy, { isStill: true });
  play(replay);
  expect(names(replay)).toEqual(names(watchAll(busy)));
  expect(replay.heard.slice(0, -1).every(({ progress }) => progress < 0.014)).toBe(true);
  expect(replay.heard.at(-1)).toMatchObject({ name: 'win', turn: 5, progress: 1 });
});
function watchAll(log: EventLog) {
  const replay = watch(log);
  play(replay);
  return replay;
}

describe('the end', () => {
  const still = {
    events: [{ type: 'turn' as const, bot: 'A' as const, facing: 'north' as const }],
  };
  const ended = (
    winner: BotId | null,
    you: BotId | undefined,
    reason: EndReason = winner ? 'destroyed' : 'turn-limit',
  ) => {
    const log = testLog({ A: at(0, 0), B: at(5, 5) }, [still, still], {
      winner,
      reason,
    });
    // Not through `Options`, where nobody would be bot A.
    const heard: SoundName[] = [];
    const page = fakePage();
    const playback = new Playback(2, page.page);
    const player = {
      start: () => undefined,
      stop: () => undefined,
      play: (name: SoundName) => heard.push(name),
    };
    followCues(playback, log, you, () => false, player);
    playback.play();
    while (playback.isPlaying) page.frame(20);
    return heard;
  };

  it.each([
    ['A', 'A', 'win'],
    ['A', 'B', 'end'],
    ['B', 'B', 'win'],
    ['B', 'A', 'end'],
    [null, 'A', 'end'],
    [null, 'B', 'end'],
    // In a match between others, somebody won, or nobody did.
    ['A', undefined, 'win'],
    ['B', undefined, 'win'],
    [null, undefined, 'end'],
  ] as const)('if %s wins and the viewer is %s, is “%s”', (winner, you, sound) => {
    expect(ended(winner, you)).toEqual([sound]);
    // The same for a winner that took more energy, though both bots may be destroyed.
    if (winner === null) return;
    for (const reason of ['destroyed-energy', 'turn-limit-energy'] as const) {
      expect(ended(winner, you, reason)).toEqual([sound]);
    }
  });

  it('isn’t given away by a jump, a step or a pause at the last turn', () => {
    const replay = watch(busy);
    const { playback, frame, heard } = replay;
    const last = busy.turns.length;
    for (const turn of [last, last - 1, last, 0, last]) playback.goTo(turn);
    expect(heard).toEqual([]);
    playback.goTo(last - 1);
    playback.play();
    for (let count = 0; count < 70; count += 1) frame(10);
    expect(playback).toMatchObject({ turn: last, isPlaying: true });
    playback.pause();
    expect(heard).toEqual([]);
    // Then it's heard once it's played, and once more the next time.
    playback.goTo(last - 1);
    play(replay);
    expect(names(replay)).toEqual(['win']);
    play(replay);
    expect(names(replay).filter((name) => name === 'win')).toHaveLength(2);
  });

  it('may ring while nothing happens, and anything the player does ends it', () => {
    for (const act of ['step', 'play'] as const) {
      const replay = watch(busy);
      const { playback, calls } = replay;
      play(replay);
      expect(calls.at(-1)).toBe('win');
      playback.setSpeed(2);
      expect(calls.at(-1)).toBe('win');
      if (act === 'step') playback.goTo(4);
      else playback.play();
      expect(calls.at(calls.lastIndexOf('win') + 1)).toBe(act === 'step' ? 'stop' : 'start');
    }
  });
});

it('is silent while paused, stepping or jumping, and stops what is heard', () => {
  const replay = watch(busy);
  const { playback, heard, calls } = replay;
  for (const turn of [1, 2, 3, 4, 5, 4, 3, 2, 1, 0, 3, 0]) playback.goTo(turn);
  expect(heard).toEqual([]);
  play(replay, 10, () => playback.progress > 0.1);
  playback.goTo(1);
  expect(calls.at(-1)).toBe('stop');
  // As with a held timeline, which pauses first.
  playback.goTo(2);
  play(replay, 10, () => playback.turn === 3 && playback.progress > 0.1);
  expect(names(replay)).toEqual(['shot', 'shot']);
  playback.pause();
  expect(calls.at(-1)).toBe('stop');
});

it('a paused turn isn’t heard later, and playing on starts with the next one', () => {
  const replay = watch(busy);
  const { playback } = replay;
  play(replay, 10, () => playback.turn === 3 && playback.progress > 0.35);
  playback.pause();
  play(replay);
  // The pickup of turn 3 came with the pause, silently.
  expect(names(replay)).toEqual(['shot', 'hit', 'shot', 'hit', 'move-failed', 'win']);
});

it('turned on in the middle of a turn, plays only what comes after that', () => {
  const replay = watch(busy);
  const { playback, end, follow, heard } = replay;
  end();
  play(replay, 10, () => playback.turn === 3 && playback.progress > 0.35);
  expect(heard).toEqual([]);
  follow();
  play(replay);
  expect(names(replay)).toEqual(['pickup', 'move-failed', 'win']);
});

it('waits in a hidden tab, and goes on where it was', () => {
  const replay = watch(busy);
  const { playback, setHidden, frame, frames, heard } = replay;
  play(replay, 10, () => playback.progress > 0.1);
  setHidden(true);
  expect(frames.size).toBe(0);
  frame(60_000);
  expect(names(replay)).toEqual(['shot']);
  setHidden(false);
  play(replay);
  expect(heard).toHaveLength(7);
});

/** The events of the log that have a sound, as it should be: one for each kind in a turn. */
function expected({ turns }: EventLog): string[] {
  return turns.flatMap(({ turn, events }) => {
    const kinds = new Set(events.map(({ type }) => type));
    return (['shot', 'hit', 'move-failed', 'pickup'] as const)
      .filter((kind) => kinds.has(kind))
      .map((kind) => `${turn} ${kind}`);
  });
}

const realMatches: [string, EventLog][] = [
  ...Object.entries(matchFixtures).map(([name, { log }]): [string, EventLog] => [name, log]),
  ...generatedMatches
    .slice(0, 60)
    .map((input, index): [string, EventLog] => [`generated ${index}`, playMatch(input).log]),
];

it('in real matches, at every speed and frame rate, each event is heard once and can be seen', () => {
  let count = 0;
  for (const [index, [name, log]] of realMatches.entries()) {
    const speed = SPEEDS[index % SPEEDS.length] ?? 1;
    // From 120 frames a second to 10, which is the longest that a frame can count for.
    for (const ms of [8, 17, 45, 100, 700]) {
      for (const isStill of [false, true]) {
        const replay = watch(log, { speed, isStill });
        play(replay, ms);
        const { heard } = replay;
        const about = `${name} at ${speed}x, ${ms} ms, ${isStill ? 'still' : 'moving'}`;
        const effects = heard.slice(0, -1);
        expect(effects.map((cue) => `${cue.turn} ${cue.name}`).sort(), about).toEqual(
          expected(log).sort(),
        );
        for (const cue of effects) expect(cue.drawn, about).toContain(cue.name);
        const last = heard.at(-1);
        expect(last, about).toMatchObject({ turn: log.turns.length, progress: 1 });
        // The account beside the arena says how it ended.
        const account = accountOf(log, last?.turn ?? 0, { names: { A: 'One', B: 'Two' } });
        expect(account.map(plainText).join(' ')).not.toBe('');
        count += heard.length;
      }
    }
  }
  expect(count).toBeGreaterThan(5000);
});

it('has nothing for moves, turns and idle bots, which could tell what a script did', () => {
  const log = testLog({ A: at(3, 6, 'east'), B: at(8, 8, 'west') }, [
    { events: [{ type: 'move', bot: 'A', x: 4, y: 6 }], A: at(4, 6, 'east') },
    { events: [{ type: 'idle', bot: 'A', reason: 'script-ended' }] },
    { events: [{ type: 'turn', bot: 'B', facing: 'north' }], B: at(8, 8, 'north') },
  ]);
  const replay = watch(log);
  play(replay);
  expect(replay.calls).toEqual(['start', 'end']);
});

it('is silent in the parts that are played through quickly, and the same everywhere else', () => {
  let silent = 0;
  for (const [name, log] of realMatches) {
    const paces = pacesOf(log);
    for (const [speed, ms] of [
      [1, 17],
      [4, 100],
    ] as const) {
      const replay = watch(log, { speed, skims: true });
      play(replay, ms);
      const { heard } = replay;
      const loud = expected(log).filter((cue) => paces[parseInt(cue)] === 'chosen');
      silent += expected(log).length - loud.length;
      expect(
        heard.slice(0, -1).map((cue) => `${cue.turn} ${cue.name}`),
        name,
      ).toEqual(expect.arrayContaining(loud));
      expect(heard, name).toHaveLength(loud.length + 1);
      for (const cue of heard.slice(0, -1)) expect(cue.drawn, name).toContain(cue.name);
      expect(heard.at(-1), name).toMatchObject({ turn: log.turns.length, progress: 1 });
    }
  }
  expect(silent).toBeGreaterThan(100);
});
