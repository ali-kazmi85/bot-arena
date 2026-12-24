// The addresses of the ranked screens. An ID is random, so none says anything about a script.

export const SUBMIT_PATH = '/workshop/submit';

/** The screen for submitting one of the player's own scripts, which only their browser has. */
export const submitLink = (scriptId: string) =>
  `${SUBMIT_PATH}?script=${encodeURIComponent(scriptId)}`;

/** Tells a player who signed in in a new tab that their script is in the one they came from. */
export const SUBMIT_IN_OTHER_TAB = `${SUBMIT_PATH}?tab=other`;

/** A submitted version: its ranking while that is under way, and then its results. */
export const versionLink = (versionId: string) => `/ranked/${encodeURIComponent(versionId)}`;
