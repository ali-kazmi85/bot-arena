/** Where a practice match can be watched, in the browser that has it. The ID says nothing about it. */
export const practiceReplayLink = (id: string) => `/replays/practice/${encodeURIComponent(id)}`;

/** Where everyone can watch a ranked match. */
export const rankedReplayLink = (id: string) => `/replays/ranked/${encodeURIComponent(id)}`;

/** A player's own ranked matches that are older than one of them, or the newest. */
export const replaysLink = (before?: string) =>
  before === undefined ? '/replays' : `/replays?before=${encodeURIComponent(before)}`;

/**
 * What the history entry of a practice match has that was just run: its result is hidden until it has
 * been watched. It isn't in the address, so any link to the match shows the result.
 */
export const HIDDEN_RESULT = { hidesResult: true };

/** Reads a history entry, which can have anything or nothing. */
export const hidesResult = (state: unknown): boolean =>
  typeof state === 'object' &&
  state !== null &&
  'hidesResult' in state &&
  state.hidesResult === true;

/**
 * Notes in the history entry of the open page that the result has been shown, for a reload or Back.
 * The router would do that only as another visit, so this changes just its part of the entry.
 */
export function noteResultShown() {
  window.history.replaceState({ ...(window.history.state as object | null), usr: null }, '');
}
