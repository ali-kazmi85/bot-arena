// Keeps one visitor from using up what everyone shares. A visitor is an address, which is only kept
// in memory: never log or store it.
import type { IncomingMessage } from 'node:http';
import { isIP } from 'node:net';
import type { Context, MiddlewareHandler } from 'hono';
import { createRateLimit } from './rateLimit.ts';

export interface VisitorLimits {
  /** How many requests can be under way at once. */
  open: number;
  perMinute: number;
}

/**
 * Many times what one player's browser sends, because a school or an office can have one address for
 * everyone. And `open` is a fraction of what can wait for a replay or a page of the leaderboard, so
 * one visitor never fills those lines. docs/architecture.md has the measurements.
 */
export const VISITOR_LIMITS: VisitorLimits = { open: 60, perMinute: 2400 };

/** How long to wait when too many requests are under way, in seconds. Most take a fraction of one. */
const RETRY_AFTER = 2;

/** The other end of the connection, which nobody can make up. Nothing if there is none. */
export function connectionAddress(c: Context): string | undefined {
  // What `@hono/node-server` gives with each request. A request without a server has nothing.
  const { incoming } = (c.env ?? {}) as { incoming?: IncomingMessage };
  return incoming?.socket.remoteAddress;
}

/**
 * Who an address counts as. A home or a phone gets a whole /64 of IPv6, and could use another
 * address of it for each request. Whatever isn't an address counts as one visitor together, so that
 * leaving it out is no way around the limits.
 */
export function visitorOf(address: string | undefined): string {
  const [plain = ''] = (address ?? '').split('%');
  const version = isIP(plain);
  if (version === 0) return 'unknown';
  if (version === 4) return plain;
  // In the one form that every way of writing it has.
  const text = new URL(`http://[${plain}]`).hostname.slice(1, -1);
  // An IPv4 address, as a server that listens on both kinds sees it.
  const [, high, low] = /^::ffff:([0-9a-f]+):([0-9a-f]+)$/.exec(text) ?? [];
  if (high !== undefined && low !== undefined) {
    const parts = [high, low].map((part) => parseInt(part, 16));
    return parts.flatMap((part) => [part >> 8, part & 255]).join('.');
  }
  const [start = '', end] = text.split('::');
  const groups = start === '' ? [] : start.split(':');
  const after = end ? end.split(':') : [];
  const zeros = Array<string>(8 - groups.length - after.length).fill('0');
  return [...groups, ...zeros, ...after].slice(0, 4).join(':');
}

interface Options {
  limits: VisitorLimits;
  addressOf: (c: Context) => string | undefined;
  clock: () => Date;
  /** Answers a request that is one too many. `wait` is in seconds. */
  refuse: (c: Context, wait: number) => Response;
}

/**
 * Goes before every endpoint that has a limit. A place is free again once the request was dealt
 * with, also when that failed. One whose client is gone keeps it for as long as it makes work.
 */
export function limitVisitors({ limits, addressOf, clock, refuse }: Options): MiddlewareHandler {
  const count = createRateLimit(limits.perMinute, 60, clock);
  /** Has only visitors with requests under way, so it can't grow beyond those. */
  const open = new Map<string, number>();
  return async (c, next) => {
    const visitor = visitorOf(addressOf(c));
    const wait = count(visitor);
    if (wait !== undefined) return refuse(c, wait);
    const others = open.get(visitor) ?? 0;
    if (others >= limits.open) return refuse(c, RETRY_AFTER);
    open.set(visitor, others + 1);
    try {
      await next();
      return undefined;
    } finally {
      const left = (open.get(visitor) ?? 1) - 1;
      if (left > 0) open.set(visitor, left);
      else open.delete(visitor);
    }
  };
}
