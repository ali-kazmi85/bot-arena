import { expect, it, vi } from 'vitest';
import { fakePage } from './fakePage.ts';
import type { Pace } from './pace.ts';
import { Playback, SPEEDS, TURN_MS, type PlaybackOptions } from './playback.ts';

function start(lastTurn: number) {
  const fake = fakePage();
  return { ...fake, playback: new Playback(lastTurn, fake.page) };
}
const read = ({ turn, progress, isPlaying }: Playback) => ({ turn, progress, isPlaying });

it('starts at the start, paused, with nothing running', () => {
  const { playback, active } = start(25);
  expect(read(playback)).toEqual({ turn: 0, progress: 1, isPlaying: false });
  expect(active()).toBe(0);
});

it.each(SPEEDS)('plays every turn in order and stops at the end, at %sx', (speed) => {
  const { playback, frame, active } = start(5);
  playback.setSpeed(speed);
  const seen: number[] = [];
  playback.subscribe(() => {
    if (seen.at(-1) !== playback.turn) seen.push(playback.turn);
  });
  playback.play();
  frame(0);
  let elapsed = 0;
  while (playback.isPlaying && elapsed < 60_000) {
    frame(20);
    elapsed += 20;
  }
  expect(seen).toEqual([1, 2, 3, 4, 5]);
  expect(Math.abs(elapsed - (5 * TURN_MS) / speed)).toBeLessThanOrEqual(20);
  expect(read(playback)).toEqual({ turn: 5, progress: 1, isPlaying: false });
  expect(active()).toBe(0);

  playback.play();
  expect(read(playback)).toEqual({ turn: 1, progress: 0, isPlaying: true });
});

it('pauses on the whole turn, and plays on from the next one', () => {
  const { playback, frame, active } = start(5);
  playback.toggle();
  frame(0);
  frame(100);
  expect(playback.progress).toBeCloseTo(100 / TURN_MS);
  playback.toggle();
  expect(read(playback)).toEqual({ turn: 1, progress: 1, isPlaying: false });
  expect(active()).toBe(0);
  playback.toggle();
  expect(read(playback)).toEqual({ turn: 2, progress: 0, isPlaying: true });
});

it('pauses on every jump, and stays within the match', () => {
  const { playback, active } = start(5);
  for (const [to, turn] of [
    [3, 3],
    [-1, 0],
    [6, 5],
  ] as const) {
    playback.play();
    playback.goTo(to);
    expect(read(playback)).toEqual({ turn, progress: 1, isPlaying: false });
    expect(active()).toBe(0);
  }
});

it('stops its frames while the tab is hidden, then plays on from the same place', () => {
  const { playback, frame, frames, setHidden, wait, active } = start(200);
  playback.play();
  frame(0);
  frame(80);
  const before = read(playback);
  setHidden(true);
  expect(frames.size).toBe(0);
  wait(3_600_000);
  setHidden(false);
  setHidden(false);
  expect(frames.size).toBe(1);
  frame(16);
  expect(read(playback)).toEqual(before);
  frame(80);
  expect(playback.progress).toBeCloseTo(160 / TURN_MS);

  // Pausing in a hidden tab leaves nothing that could start it again.
  setHidden(true);
  playback.pause();
  expect(active()).toBe(0);
});

it('doesn’t start its frames in a tab that is already hidden', () => {
  const { playback, frames, setHidden } = start(5);
  setHidden(true);
  playback.play();
  expect(frames.size).toBe(0);
  setHidden(false);
  expect(frames.size).toBe(1);
});

it('doesn’t jump ahead after a frame that took very long', () => {
  const { playback, frame } = start(200);
  playback.setSpeed(4);
  playback.play();
  frame(0);
  frame(60_000);
  expect(playback.turn).toBe(1);
});

it('tells its listeners about each change, until they leave', () => {
  const { playback } = start(5);
  const listener = vi.fn();
  const leave = playback.subscribe(listener);
  playback.play();
  playback.setSpeed(2);
  playback.goTo(2);
  expect(listener).toHaveBeenCalledTimes(3);
  playback.goTo(2);
  expect(listener).toHaveBeenCalledTimes(3);
  leave();
  playback.goTo(3);
  expect(listener).toHaveBeenCalledTimes(3);
});

it('keeps the speed that a turn began at until the next one', () => {
  const { playback, frame } = start(5);
  playback.setSpeed(4);
  playback.play();
  frame(0);
  frame(20);
  playback.setSpeed(0.5);
  expect([playback.turn, playback.speed, playback.turnSpeed]).toEqual([1, 0.5, 4]);
  while (playback.turn === 1) frame(90);
  expect(playback.turnSpeed).toBe(0.5);
  playback.pause();
  playback.setSpeed(2);
  playback.play();
  expect(playback.turnSpeed).toBe(2);
});

it('has ended only once the last turn was played, until anything moves', () => {
  const { playback, frame } = start(2);
  const playToEnd = () => {
    playback.play();
    frame(0);
    while (playback.isPlaying) {
      expect(playback.hasEnded).toBe(false);
      frame(50);
    }
  };
  playback.goTo(2);
  expect(playback.hasEnded).toBe(false);
  playToEnd();
  expect(playback.hasEnded).toBe(true);
  // Neither of these moves anything.
  playback.setSpeed(4);
  playback.goTo(2);
  expect(playback.hasEnded).toBe(true);
  playback.goTo(1);
  expect(playback.hasEnded).toBe(false);
  // A pause in the last turn shows its end, but it wasn't played.
  playback.play();
  frame(0);
  playback.pause();
  expect(read(playback)).toEqual({ turn: 2, progress: 1, isPlaying: false });
  expect(playback.hasEnded).toBe(false);
  playToEnd();
  playback.play();
  expect(playback.hasEnded).toBe(false);
});

/** Turns 1 and 2 at the chosen speed, then ten quiet ones, two chosen ones, and the end. */
const paces: Pace[] = [
  ...Array.from({ length: 3 }, (): Pace => 'chosen'),
  ...Array.from({ length: 10 }, (): Pace => 'quiet'),
  ...Array.from({ length: 2 }, (): Pace => 'chosen'),
  ...Array.from({ length: 20 }, (): Pace => 'ending'),
];
const LAST = paces.length - 1;

function startPaced(options: PlaybackOptions = {}) {
  const fake = fakePage();
  return { ...fake, playback: new Playback(LAST, fake.page, { paces, ...options }) };
}

/** How many milliseconds each turn was on the screen while the match played, by the pace it had. */
function timesOf({ playback, frame }: ReturnType<typeof startPaced>, ms = 1) {
  const times: Record<Pace, number> = { chosen: 0, quiet: 0, ending: 0 };
  playback.play();
  frame(0);
  while (playback.isPlaying) {
    times[playback.pace] += ms;
    frame(ms);
  }
  return times;
}

it.each(SPEEDS)('plays quiet turns quickly and the others at the chosen speed, at %sx', (speed) => {
  const paced = startPaced();
  paced.playback.setSpeed(speed);
  const times = timesOf(paced);
  const near = (time: number, expected: number) => {
    expect(Math.abs(time - expected)).toBeLessThanOrEqual(3);
  };
  near(times.chosen, (4 * TURN_MS) / speed);
  near(times.quiet, (10 * TURN_MS) / 8);
  near(times.ending, (20 * TURN_MS) / 16);
});

it('plays every turn at the chosen speed if that is to stay steady', () => {
  const steady = startPaced({ isSteady: true });
  expect(timesOf(steady)).toEqual({
    chosen: expect.closeTo(LAST * TURN_MS, -1) as number,
    quiet: 0,
    ending: 0,
  });
  steady.playback.goTo(3);
  steady.playback.play();
  expect([steady.playback.pace, steady.playback.isSkimming]).toEqual(['chosen', false]);
  steady.playback.setSteady(false);
  expect(steady.playback.pace).toBe('quiet');
  // As with the speed, what depends on it changes with the next turn.
  expect(steady.playback.isSkimming).toBe(false);
  steady.frame(0);
  while (steady.playback.turn === 4) steady.frame(10);
  expect(steady.playback.isSkimming).toBe(true);
  steady.playback.setSteady(true);
  expect(steady.playback.pace).toBe('chosen');
});

it('finishes several quick turns in one slow frame, and loses no time', () => {
  const { playback, frame } = startPaced();
  playback.goTo(14);
  playback.play();
  frame(0);
  // Two turns of 50 ms each.
  frame(100);
  expect(playback.turn).toBe(17);
  expect(playback.progress).toBeCloseTo(0);
  playback.goTo(11);
  playback.play();
  frame(0);
  frame(75);
  // 25 ms of the last quiet turn are left, so the other 25 belong to the next turn, at 1x.
  frame(50);
  expect(playback.turn).toBe(13);
  expect(playback.progress).toBeCloseTo(25 / TURN_MS);
});

it('has no pace of its own while it’s paused', () => {
  const { playback } = startPaced();
  playback.goTo(6);
  expect(playback.pace).toBe('chosen');
  playback.play();
  expect(playback.pace).toBe('quiet');
  playback.pause();
  expect(playback.pace).toBe('chosen');
});

it('hides the end until it has been shown, however it’s reached', () => {
  const hidden = () => startPaced({ isHidden: true });
  for (const reach of [
    ({ playback }: ReturnType<typeof hidden>) => {
      playback.goTo(LAST);
    },
    ({ playback }: ReturnType<typeof hidden>) => {
      playback.goTo(200);
    },
    ({ playback }: ReturnType<typeof hidden>) => {
      playback.reveal();
    },
    ({ playback, frame }: ReturnType<typeof hidden>) => {
      playback.goTo(LAST - 1);
      playback.play();
      frame(0);
      // The last turn is on the screen, but not its end.
      expect([playback.turn, playback.isHidden]).toEqual([LAST, true]);
      playback.pause();
    },
    (paced: ReturnType<typeof hidden>) => {
      const leave = paced.playback.subscribe(() => {
        expect(paced.playback.isHidden).toBe(paced.playback.isPlaying);
      });
      timesOf(paced);
      leave();
    },
  ]) {
    const paced = hidden();
    expect(paced.playback.isHidden).toBe(true);
    reach(paced);
    expect(paced.playback.isHidden).toBe(false);
    // It's no secret any more, wherever the player goes.
    paced.playback.goTo(0);
    paced.playback.play();
    expect(paced.playback.isHidden).toBe(false);
  }
  expect(startPaced().playback.isHidden).toBe(false);
});

it('leaves everything as it is when the end is told early', () => {
  const { playback, frame } = startPaced({ isHidden: true });
  playback.play();
  frame(0);
  frame(50);
  const before = read(playback);
  playback.reveal();
  expect(read(playback)).toEqual(before);
});

it('knows the last turn whose end was shown', () => {
  const { playback, frame } = startPaced({ isHidden: true, seen: 2 });
  const seen = () => [playback.shown, playback.seen];
  expect(seen()).toEqual([0, 2]);
  playback.goTo(4);
  expect(seen()).toEqual([4, 4]);
  playback.play();
  frame(0);
  // The fifth is still being shown.
  expect(seen()).toEqual([4, 4]);
  while (playback.turn === 5) frame(10);
  expect(seen()).toEqual([5, 5]);
  playback.goTo(1);
  expect(seen()).toEqual([1, 5]);
});
