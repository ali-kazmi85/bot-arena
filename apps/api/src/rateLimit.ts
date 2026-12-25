import type { Context } from 'hono';
import { sendError } from './http.ts';

/** How many players or visitors are counted before all counts start again, to bound the memory. */
const MAX_KEYS = 100_000;

/**
 * Lets each player or visitor make so many requests in a time, in seconds. It counts one, and
 * returns how many seconds to wait if that was too many.
 *
 * It's a brake on someone who keeps a server busy, and not an exact limit: every running copy of
 * the API counts for itself, in memory, and starts again when it does. Everyone shares the start
 * of the window, so there is one thing to forget and nothing to clean up.
 */
export function createRateLimit(limit: number, seconds: number, clock: () => Date) {
  const counts = new Map<string, number>();
  let endsAt = 0;
  return (key: string): number | undefined => {
    const now = clock().getTime();
    if (now >= endsAt) {
      counts.clear();
      endsAt = now + seconds * 1000;
    } else if (counts.size >= MAX_KEYS && !counts.has(key)) counts.clear();
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    return count <= limit ? undefined : Math.ceil((endsAt - now) / 1000);
  };
}

/** Refuses a request for now. `wait` is in seconds. */
export function sendRateLimited(c: Context, wait: number): Response {
  c.header('Retry-After', String(wait));
  return sendError(c, { error: 'rate-limited' });
}
