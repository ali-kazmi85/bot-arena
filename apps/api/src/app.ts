import type { ApiError } from '@bot-arena/contracts';
import { Hono } from 'hono';

export interface AppOptions {
  /** The Git commit this copy was built from. Anything that isn't a commit hash is ignored. */
  commit?: string | undefined;
}

export function createApp({ commit }: AppOptions = {}) {
  // Health is public, so a variable set to the wrong value must not be repeated there.
  const deployed = commit !== undefined && /^[0-9a-f]{40}$/.test(commit) ? commit : null;

  const app = new Hono();
  app.get('/api/health', (c) => c.json({ status: 'ok', commit: deployed }));
  app.notFound((c) => c.json({ error: 'not-found' } satisfies ApiError, 404));
  return app;
}
