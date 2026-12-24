import type { ApiError } from '@bot-arena/contracts';
import { Hono } from 'hono';
import { routePath } from 'hono/route';
import type { Database } from './database/client.ts';
import { codeOf } from './errorCode.ts';
import { noStore, refuseCrossSite, sendError } from './http.ts';
import { addMe } from './me.ts';
import { addSignIn } from './signIn/index.ts';
import type { SignInOptions } from './signIn/index.ts';
import { addVersions } from './versions/index.ts';

export interface AppOptions {
  /** The Git commit this copy was built from. Anything that isn't a commit hash is ignored. */
  commit?: string | undefined;
  /** Without one, only ranked play is missing. */
  database?: Pick<Database, 'isReachable' | 'db' | 'transaction'> | undefined;
  /** From `signInFromEnv`. Without it, or without a database, nobody can sign in. */
  signIn?: SignInOptions | 'invalid' | undefined;
  clock?: () => Date;
}

export function createApp({ commit, database, signIn, clock = () => new Date() }: AppOptions = {}) {
  // Health is public, so a variable set to the wrong value must not be repeated there.
  const deployed = commit !== undefined && /^[0-9a-f]{40}$/.test(commit) ? commit : null;
  const options = signIn === 'invalid' ? undefined : signIn;
  const state = options ? 'configured' : (signIn ?? 'not-configured');

  const app = new Hono();
  app.use(noStore, refuseCrossSite(options?.siteUrl));
  app.get('/api/health', async (c) => {
    const health = (status: string, answer: string) => ({
      status,
      commit: deployed,
      database: answer,
      signIn: state,
    });
    if (!database) return c.json(health('ok', 'not-configured'));
    if (await database.isReachable()) return c.json(health('ok', 'ok'));
    return c.json(health('unavailable', 'unreachable'), 503);
  });
  const signedIn = addSignIn(app, options, database, clock);
  addMe(app, signedIn, database?.db);
  addVersions(app, signedIn, database, clock);

  app.notFound((c) => c.json({ error: 'not-found' } satisfies ApiError, 404));
  app.onError((error, c) => {
    // Never the error itself. A failed query's message has the values that were sent.
    console.error(`API: ${c.req.method} ${routePath(c, -1)} failed (${codeOf(error)}).`);
    return sendError(c, { error: 'internal' });
  });
  return app;
}
