import type { EventLog } from '@bot-arena/contracts';
import { playMatch } from '@bot-arena/engine';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { generatedMatches } from '../../../../../packages/engine/test/generated.ts';
import { fakePage } from '../fakePage.ts';
import { Playback, SPEEDS } from '../playback.ts';
import { at, testLog } from '../testMatch.ts';
import { createFakeAudio } from './fakeAudio.ts';
import { Mixer } from './mixer.ts';
import { RECIPES } from './recipes.ts';
import { SoundSettings } from './settings.ts';
import { SoundModel } from './soundModel.ts';
import { MAX_SOUNDS, render } from './synth.ts';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const nameOf = new Map(
  Object.entries(RECIPES).map(([name, recipe]) => [render(recipe).length, name]),
);
const pickups = [at(0, 0), at(11, 0), at(0, 11), at(11, 11)].map(({ x, y }) => ({ x, y }));

/** More than any real turn has: every effect, from both bots, on every one of 30 turns. */
const busiest = testLog(
  { A: at(3, 6, 'east'), B: at(6, 6, 'west'), pickups },
  Array.from({ length: 30 }, () => ({
    events: [
      { type: 'shot', bot: 'A', x: 6, y: 6 },
      { type: 'shot', bot: 'B', x: 3, y: 6 },
      { type: 'hit', bot: 'A', health: 2 },
      { type: 'hit', bot: 'B', health: 2 },
    ],
  })),
  { winner: 'A', reason: 'destroyed' },
);

/** A browser with a replay in it, whose clock moves only with `frame`. */
function browser(log: EventLog = busiest) {
  const page = fakePage();
  const audio = createFakeAudio(() => performance.now());
  const data = new Map<string, string>();
  const settings = new SoundSettings(() => ({
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
  }));
  const state = { loads: 0, isOffline: false, hasAudio: true };
  const playback = new Playback(log.turns.length, page.page);
  const sound = new SoundModel({ log, you: 'A', playback }, settings, {
    createContext: () => {
      if (!state.hasAudio) throw new ReferenceError('AudioContext is not defined');
      return new audio.AudioContext();
    },
    loadMixer: () => {
      state.loads += 1;
      return state.isOffline ? Promise.reject(new TypeError('Failed')) : Promise.resolve(Mixer);
    },
    isStill: () => false,
    document: page.page.document,
  });
  const wait = async (ms: number) => {
    await vi.advanceTimersByTimeAsync(ms);
    page.frame(ms);
  };
  return {
    ...{ page, audio, settings, state, playback, sound, wait, data },
    names: () => audio.played.map(({ length }) => nameOf.get(length)),
    playToEnd: async (ms = 16) => {
      if (!playback.isPlaying) playback.play();
      while (playback.isPlaying) await wait(ms);
    },
  };
}
const read = ({ isOn, volume, problem }: SoundModel) => ({ isOn, volume, problem });

it('does nothing at all while it’s off: no context, no code, no listener', async () => {
  const { sound, audio, state, playback, page, wait, playToEnd } = browser();
  const close = sound.open();
  playback.play();
  await wait(16);
  // Playback's own frame and listener.
  expect(page.active()).toBe(2);
  await playToEnd(50);
  expect({ made: audio.made, loads: state.loads }).toEqual({ made: 0, loads: 0 });
  sound.setVolume(20);
  close();
  expect(audio.made).toBe(0);
});

it('on from an earlier visit, loads the code at once but waits for Play with its context', async () => {
  const { sound, audio, state, settings, playback, wait } = browser();
  settings.save({ isOn: true, volume: 50 });
  sound.open();
  await wait(5000);
  expect(state.loads).toBe(1);
  expect(audio.made).toBe(0);
  expect(read(sound)).toEqual({ isOn: true, volume: 50, problem: null });
  playback.play();
  expect(audio.made).toBe(1);
  expect(audio.volume).toBeLessThanOrEqual(1);
  for (let count = 0; count < 3; count += 1) await wait(16);
  expect(audio.played.length).toBe(1);
  expect(audio.volume).toBe(0.25);
});

it('turning it off stops what is heard and leaves nothing', async () => {
  const { sound, audio, playback, page, wait } = browser();
  const close = sound.open();
  sound.toggle();
  playback.play();
  for (let count = 0; count < 4; count += 1) await wait(16);
  expect(audio.heard()).toHaveLength(1);
  sound.toggle();
  expect(sound.isOn).toBe(false);
  await wait(16);
  expect(audio.heard()).toEqual([]);
  expect(page.active()).toBe(2);
  await wait(100);
  expect(audio.open).toBe(0);
  const count = audio.played.length;
  await wait(100);
  await wait(500);
  expect(audio.played).toHaveLength(count);
  close();
  expect(vi.getTimerCount()).toBe(0);
});

it('on, off and on again quickly, any number of times, plays each sound once', async () => {
  for (let presses = 1; presses <= 7; presses += 1) {
    const { sound, audio, settings, names, wait, playToEnd } = browser();
    const close = sound.open();
    for (let count = 0; count < presses; count += 1) sound.toggle();
    await wait(200);
    await playToEnd(16);
    const isOn = presses % 2 === 1;
    expect(settings.choice.isOn).toBe(isOn);
    expect(audio.open).toBe(isOn ? 1 : 0);
    expect(names()).toHaveLength(isOn ? 61 : 0);
    close();
    await wait(100);
    expect(audio.open).toBe(0);
  }
});

it.each(['pause', 'jump', 'close', 'hide'] as const)('%s ends every sound at once', async (how) => {
  const { sound, audio, playback, page, wait } = browser();
  const close = sound.open();
  sound.toggle();
  playback.setSpeed(4);
  playback.play();
  await wait(16);
  await wait(16);
  expect(audio.heard()).toHaveLength(2);
  if (how === 'pause') playback.pause();
  else if (how === 'jump') playback.goTo(20);
  else if (how === 'hide') page.setHidden(true);
  else {
    // As `Replay` does, which pauses too.
    close();
  }
  // The fade takes 15 ms.
  await vi.advanceTimersByTimeAsync(16);
  expect(audio.heard()).toEqual([]);
  if (how === 'close') playback.pause();
  await vi.advanceTimersByTimeAsync(3000);
  expect(audio.played).toHaveLength(2);
  expect(audio.open).toBe(how === 'close' ? 0 : 1);
});

it.each(SPEEDS)('on the busiest match at %sx, never plays more than the limit', async (speed) => {
  // Real matches never have this much. Every turn has all four kinds of effect.
  const crowded = {
    ...busiest,
    turns: busiest.turns.map((turn) => ({
      ...turn,
      events: [
        ...turn.events.filter(({ type }) => type !== 'match-end'),
        { type: 'move-failed' as const, bot: 'A' as const, reason: 'wall' as const },
        { type: 'pickup' as const, bot: 'B' as const, x: 0, y: 0, health: 3 },
      ],
    })),
  };
  for (const log of [busiest, crowded]) {
    const { sound, audio, playback, names, playToEnd } = browser(log);
    sound.open();
    sound.toggle();
    playback.setSpeed(speed);
    await playToEnd(8);
    // Playing again cuts off the end of the match.
    await playToEnd(8);
    expect(audio.atOnce()).toBeLessThanOrEqual(MAX_SOUNDS);
    // The end always has a place.
    expect(names().filter((name) => name === 'win')).toHaveLength(2);
    expect(audio.played.length).toBeGreaterThan(60);
    if (log === crowded && speed === 4) {
      // The limit was reached, or this would prove nothing.
      expect(audio.atOnce()).toBe(MAX_SOUNDS - 1);
      expect(audio.played.length).toBeLessThan(2 * (30 * 4 + 1));
    }
  }
});

it('leaves out what is over the limit, but keeps the last place for the end', () => {
  const audio = createFakeAudio(() => performance.now());
  const context = new audio.AudioContext();
  void context.resume();
  const mixer = new Mixer(context, 50);
  for (let count = 0; count < 10; count += 1) mixer.play('hit');
  expect(audio.played).toHaveLength(MAX_SOUNDS - 1);
  mixer.play('win');
  mixer.play('end');
  expect(audio.atOnce()).toBe(MAX_SOUNDS);
  expect(audio.played).toHaveLength(MAX_SOUNDS);
  // Those that have ended make room.
  vi.advanceTimersByTime(200);
  mixer.play('hit');
  expect(audio.played).toHaveLength(MAX_SOUNDS + 1);
});

it('in real matches at 4x, the limit leaves nothing out', async () => {
  for (const input of generatedMatches.slice(0, 40)) {
    const { log } = playMatch(input);
    const { sound, audio, playback, names, playToEnd } = browser(log);
    sound.open();
    sound.toggle();
    playback.setSpeed(4);
    await playToEnd(16);
    const kinds = ['shot', 'hit', 'move-failed', 'pickup'];
    const events = log.turns.flatMap(({ events: all }) => [
      ...new Set(all.map(({ type }) => type).filter((type) => kinds.includes(type))),
    ]);
    expect(names().slice(0, -1).sort()).toEqual(events.sort());
    expect(audio.atOnce()).toBeLessThanOrEqual(MAX_SOUNDS);
  }
});

it('says so if the browser holds sound back, and a press of the button gets it going', async () => {
  const { sound, audio, settings, playback, wait } = browser();
  settings.save({ isOn: true, volume: 50 });
  sound.open();
  audio.isBlocked = true;
  playback.play();
  for (let count = 0; count < 13; count += 1) await wait(50);
  expect(read(sound)).toMatchObject({ isOn: true, problem: null });
  // A page that is held up, so that nothing new comes while the time runs out.
  await vi.advanceTimersByTimeAsync(400);
  expect(read(sound)).toMatchObject({ isOn: false, problem: 'blocked' });
  expect(audio.played).toEqual([]);
  // The next visit tries again.
  expect(settings.choice.isOn).toBe(true);

  audio.isBlocked = false;
  sound.toggle();
  expect(read(sound)).toMatchObject({ isOn: true, problem: null });
  // Nothing that was held back comes now.
  expect(audio.played).toEqual([]);
  for (let count = 0; count < 9; count += 1) await wait(100);
  expect(audio.played.length).toBeGreaterThan(0);
  expect(audio.made).toBe(1);
});

it('a browser that starts right inside the call isn’t taken for one that holds sound back', async () => {
  const { sound, audio, playback, wait } = browser();
  sound.open();
  sound.toggle();
  // It was running before the call returned, so no news of it comes later.
  expect(audio.contexts.map(({ state }) => state)).toEqual(['running']);
  await vi.advanceTimersByTimeAsync(5000);
  expect(read(sound)).toMatchObject({ isOn: true, problem: null });

  // The same when it takes the sound away for a moment and gives it back in the call.
  playback.play();
  await wait(16);
  audio.contexts[0]?.change('suspended');
  expect(audio.contexts.map(({ state }) => state)).toEqual(['running']);
  await vi.advanceTimersByTimeAsync(5000);
  expect(read(sound)).toMatchObject({ isOn: true, problem: null });
});

it('playing again, which is a click too, also gets a blocked sound going', async () => {
  const { sound, audio, settings, playback, wait } = browser();
  settings.save({ isOn: true, volume: 50 });
  sound.open();
  audio.isBlocked = true;
  playback.play();
  await wait(1100);
  expect(sound.problem).toBe('blocked');
  audio.isBlocked = false;
  playback.toggle();
  playback.toggle();
  expect(read(sound)).toMatchObject({ isOn: true, problem: null });
});

it('a browser that takes a moment to start still plays the first shot, but nothing old', async () => {
  for (const [delay, turn] of [
    [100, 1],
    // By now the hit of turn 1, after 240 ms, is long gone too.
    [600, 2],
  ] as const) {
    const { sound, audio, settings, playback, names, wait } = browser();
    settings.save({ isOn: true, volume: 50 });
    sound.open();
    audio.delay = delay;
    playback.play();
    for (let count = 0; count < 200 && audio.played.length === 0; count += 1) await wait(10);
    expect(names()).toEqual(['shot']);
    expect(playback.turn).toBe(turn);
    expect(sound.problem).toBeNull();
  }
});

it('if the browser takes the sound away in the middle, asks for it back, and says if it can’t', async () => {
  const { sound, audio, playback, wait } = browser();
  sound.open();
  sound.toggle();
  playback.play();
  await wait(100);
  const [context] = audio.contexts;
  context?.change('interrupted');
  expect(context?.state).toBe('running');
  audio.isBlocked = true;
  context?.change('suspended');
  await wait(1100);
  expect(sound.problem).toBe('blocked');
  context?.change('running');
  expect(sound.problem).toBeNull();
});

it('without Web Audio, says so, plays on in silence, and stays off for the next replay', async () => {
  const { sound, audio, state, settings, playback, page, wait, playToEnd } = browser();
  state.hasAudio = false;
  sound.open();
  for (let count = 0; count < 2; count += 1) {
    sound.toggle();
    await wait(20);
    expect(read(sound)).toMatchObject({ isOn: false, problem: 'unavailable' });
    expect(settings.choice.isOn).toBe(false);
  }
  playback.play();
  expect(page.active()).toBe(2);
  await playToEnd(50);
  expect(playback.hasEnded).toBe(true);
  expect(audio.played).toEqual([]);
});

it('if its code can’t be loaded, says so, and the next press or Play tries again', async () => {
  const { sound, audio, state, playback, wait } = browser();
  state.isOffline = true;
  sound.open();
  sound.toggle();
  await wait(20);
  expect(read(sound)).toMatchObject({ isOn: false, problem: 'not-loaded' });
  state.isOffline = false;
  sound.toggle();
  await wait(20);
  expect(read(sound)).toMatchObject({ isOn: true, problem: null });
  playback.play();
  await wait(16);
  await wait(16);
  expect(audio.played).toHaveLength(1);
  expect(audio.open).toBe(1);
});

it('the volume changes at once, and turning sound on at 0 makes it heard again', async () => {
  const { sound, audio, wait } = browser();
  sound.open();
  sound.toggle();
  await wait(20);
  expect(audio.volume).toBeCloseTo(0.49);
  sound.setVolume(100);
  expect(audio.volume).toBe(1);
  sound.setVolume(0);
  expect(audio.volume).toBe(0);
  expect(read(sound)).toEqual({ isOn: true, volume: 0, problem: null });
  sound.toggle();
  expect(read(sound)).toMatchObject({ isOn: false, volume: 0 });
  sound.toggle();
  expect(read(sound)).toMatchObject({ isOn: true, volume: 70 });
  // A volume that can be heard is kept.
  sound.setVolume(5);
  sound.toggle();
  sound.toggle();
  expect(sound.volume).toBe(5);
});
