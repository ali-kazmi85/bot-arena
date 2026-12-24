/** The pause after an answer, in milliseconds. In a hidden tab nobody is waiting for it. */
export const PAUSE = 1_000;
export const HIDDEN_PAUSE = 10_000;
/** The longest pause while the server doesn't answer. */
export const MAX_PAUSE = 15_000;
/** The longest pause that the server can ask for, in seconds. */
const MAX_RETRY_AFTER = 60;

/** How long the server asked to be left alone, in milliseconds. */
export const askedPause = (retryAfter = 0) => Math.min(retryAfter, MAX_RETRY_AFTER) * 1_000;

/** The pause after so many tries in a row without an answer. The server can ask for a longer one. */
export function pauseAfter(failures: number, retryAfter: number | undefined, isHidden: boolean) {
  const growing = Math.min(PAUSE * 2 ** failures, MAX_PAUSE);
  return Math.max(growing, askedPause(retryAfter), isHidden ? HIDDEN_PAUSE : 0);
}
