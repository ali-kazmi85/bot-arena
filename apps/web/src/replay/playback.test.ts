import { expect, it, vi } from 'vitest';
import { Playback, SPEEDS, TURN_MS } from './playback.ts';

/** A page whose frames and visibility the test controls. */
function fakePage() {
  const frames = new Map<number, FrameRequestCallback>();
  const listeners = new Set<() => void>();
  let id = 0;
  let time = 5000;
  const document = {
    hidden: false,
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  };
  return {
    page: {
      document: document as unknown as Document,
      requestAnimationFrame: (callback: FrameRequestCallback) => {
        id += 1;
        frames.set(id, callback);
        return id;
      },
      cancelAnimationFrame: (frame: number) => frames.delete(frame),
    },
    /** What is still running. */
    active: () => frames.size + listeners.size,
    frames,
    frame: (ms: number) => {
      time += ms;
      const due = [...frames.values()];
      frames.clear();
      for (const callback of due) callback(time);
    },
    setHidden: (hidden: boolean) => {
      document.hidden = hidden;
      for (const listener of [...listeners]) listener();
    },
    wait: (ms: number) => {
      time += ms;
    },
  };
}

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
