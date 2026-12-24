export interface Limit {
  /** Runs one of a worker's steps, before anything that waits in `later`. */
  first: <T>(run: () => Promise<T>) => Promise<T>;
  /** Runs something that nobody's run depends on yet. */
  later: <T>(run: () => Promise<T>) => Promise<T>;
}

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
