// The API as one Vercel function. Vercel calls the default export with Node's request and response.
import { createApp } from '@bot-arena/api/app';
import { openDatabase } from '@bot-arena/api/database';
import { signInFromEnv } from '@bot-arena/api/sign-in-settings';
import { getRequestListener } from '@hono/node-server';
import { visitorAddress } from './visitorAddress.ts';

interface RequestContext {
  waitUntil?: (work: Promise<unknown>) => void;
}

/**
 * Keeps the function running until `work` is done. This is all that `waitUntil` of Vercel's package
 * `@vercel/functions` does (4.0.8), without its other parts. Outside Vercel there is no context, and
 * the work goes on by itself.
 */
function background(work: () => Promise<void>): void {
  const contexts = (globalThis as Record<symbol, { get?: () => RequestContext | undefined }>)[
    Symbol.for('@vercel/request-context')
  ];
  const context = contexts?.get?.();
  const done = work();
  context?.waitUntil?.(done);
}

// Only production has this address and Google's settings (see docs/production.md).
const url = process.env['DATABASE_URL'];

export default getRequestListener(
  createApp({
    commit: process.env['VERCEL_GIT_COMMIT_SHA'],
    database: url ? openDatabase(url) : undefined,
    signIn: signInFromEnv(process.env),
    background,
    addressOf: visitorAddress,
  }).fetch,
);
