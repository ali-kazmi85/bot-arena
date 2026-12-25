import type { Place } from '../../replay/Replay.tsx';

/**
 * The turn that each visit to a replay was at, for going back to it. A reload starts again. A visit
 * is an entry of the browser's history, so it says nothing about the match or who watched it.
 */
export const lastTurns = new Map<string, Place>();

/** The practice matches that were run since the page was loaded. Only these start by themselves. */
export const justRun = new Set<string>();
