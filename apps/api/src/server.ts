import { serve } from '@hono/node-server';
import { portFromEnv } from '../../../scripts/port.ts';
import { createApp } from './app.ts';

const port = portFromEnv('API_PORT', 8787);
serve({ fetch: createApp().fetch, hostname: '127.0.0.1', port }, () => {
  console.log(`API listening on http://127.0.0.1:${port}`);
});
