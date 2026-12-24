/** What the ranked screens need to ask the server at the right time. */
export interface Clock {
  isHidden: () => boolean;
  /** Calls back after so many milliseconds, unless what it returns is called before. */
  wait: (milliseconds: number, done: () => void) => () => void;
  /** A clock for measuring, in milliseconds. */
  now: () => number;
}

export const browserClock: Clock = {
  isHidden: () => document.visibilityState === 'hidden',
  wait: (milliseconds, done) => {
    const timer = setTimeout(done, milliseconds);
    return () => {
      clearTimeout(timer);
    };
  },
  now: () => performance.now(),
};
