import type { Context } from 'hono';
import { sendError } from './http.ts';

/**
 * Lets each player make so many requests in a time, in seconds, and answers more with
 * `rate-limited`. It returns the refusal, if there is one.
 *
 * It's a brake on a player who keeps a server busy, and not an exact limit: every running copy of
 * the API counts for itself, in memory, and starts again when it does. All players share the start
 * of the window, so there is one thing to forget and nothing to clean up.
 */
export function createRateLimit(limit: number, seconds: number, clock: () => Date) {
  const counts = new Map<string, number>();
  let endsAt = 0;
  return (c: Context, playerId: string): Response | undefined => {
    const now = clock().getTime();
    if (now >= endsAt) {
      counts.clear();
      endsAt = now + seconds * 1000;
    }
    const count = (counts.get(playerId) ?? 0) + 1;
    counts.set(playerId, count);
    if (count <= limit) return undefined;
    c.header('Retry-After', String(Math.ceil((endsAt - now) / 1000)));
    return sendError(c, { error: 'rate-limited' });
  };
}
