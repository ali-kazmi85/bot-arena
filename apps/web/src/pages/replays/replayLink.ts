/** Where a practice match can be watched, in the browser that has it. The ID says nothing about it. */
export const practiceReplayLink = (id: string) => `/replays/practice/${encodeURIComponent(id)}`;

/** Where everyone can watch a ranked match. */
export const rankedReplayLink = (id: string) => `/replays/ranked/${encodeURIComponent(id)}`;

/** A player's own ranked matches that are older than one of them, or the newest. */
export const replaysLink = (before?: string) =>
  before === undefined ? '/replays' : `/replays?before=${encodeURIComponent(before)}`;
