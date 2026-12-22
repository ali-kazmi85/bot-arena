import { serve } from '@hono/node-server';
import { portFromEnv } from '../../../scripts/port.ts';
import { createApp } from './app.ts';

const port = portFromEnv('API_PORT', 8787);
// Only this machine can reach the default. In a container, the API needs 0.0.0.0.
const hostname = process.env['API_HOST'] || '127.0.0.1';
const app = createApp({ commit: process.env['COMMIT_SHA'] });
serve({ fetch: app.fetch, hostname, port }, ({ address }) => {
  console.log(`API listening on ${address}, port ${port}`);
});
