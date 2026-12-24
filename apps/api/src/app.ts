import type { ApiError } from '@bot-arena/contracts';
import { Hono } from 'hono';
import type { Database } from './database/client.ts';

export interface AppOptions {
  /** The Git commit this copy was built from. Anything that isn't a commit hash is ignored. */
  commit?: string | undefined;
  /** Without one, only ranked play is missing. */
  database?: Pick<Database, 'isReachable'> | undefined;
}

export function createApp({ commit, database }: AppOptions = {}) {
  // Health is public, so a variable set to the wrong value must not be repeated there.
  const deployed = commit !== undefined && /^[0-9a-f]{40}$/.test(commit) ? commit : null;

  const app = new Hono();
  app.get('/api/health', async (c) => {
    if (!database) return c.json({ status: 'ok', commit: deployed, database: 'not-configured' });
    if (await database.isReachable()) {
      return c.json({ status: 'ok', commit: deployed, database: 'ok' });
    }
    return c.json({ status: 'unavailable', commit: deployed, database: 'unreachable' }, 503);
  });
  app.notFound((c) => c.json({ error: 'not-found' } satisfies ApiError, 404));
  return app;
}
