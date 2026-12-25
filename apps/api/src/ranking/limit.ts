export interface Limit {
  /** Runs one of a worker's steps, before anything that waits in `later`. */
  first: <T>(run: () => Promise<T>) => Promise<T>;
  /** Runs something that nobody's run depends on yet. */
  later: <T>(run: () => Promise<T>) => Promise<T>;
}

/**
 * Lets so many requests run at once, and so many more wait for their turn. One whose client is gone
 * leaves the line at once, and never runs. Each says so in place of its result.
 */
export function createLine(free: number, maxWaiting: number) {
  const line = new Set<() => void>();
  return async <T>(run: () => Promise<T>, signal: AbortSignal): Promise<T | 'full' | 'gone'> => {
    if (signal.aborted) return 'gone';
    if (free > 0) free -= 1;
    else if (line.size >= maxWaiting) return 'full';
    else if (!(await turnIn(line, signal))) return 'gone';
    try {
      return await run();
    } finally {
      const [next] = line;
      if (next) next();
      else free += 1;
    }
  };
}

/** Whether the turn came before the client was gone. */
const turnIn = (line: Set<() => void>, signal: AbortSignal) =>
  new Promise<boolean>((resolve) => {
    const leave = (hasTurn: boolean) => {
      line.delete(start);
      signal.removeEventListener('abort', giveUp);
      resolve(hasTurn);
    };
    const start = () => {
      leave(true);
    };
    const giveUp = () => {
      leave(false);
    };
    line.add(start);
    signal.addEventListener('abort', giveUp);
  });

/** Lets so many run at once. The others wait for their turn. */
export function createLimit(free: number): Limit {
  const first: (() => void)[] = [];
  const later: (() => void)[] = [];
  const waitIn =
    (line: (() => void)[]): Limit['first'] =>
    async (run) => {
      if (free > 0) free -= 1;
      else await new Promise<void>((resolve) => line.push(resolve));
      try {
        return await run();
      } finally {
        const next = first.shift() ?? later.shift();
        if (next) next();
        else free += 1;
      }
    };
  return { first: waitIn(first), later: waitIn(later) };
}
