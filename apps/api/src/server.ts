import { serve } from '@hono/node-server';
import { portFromEnv } from '../../../scripts/port.ts';
import { createApp } from './app.ts';
import { openDatabase } from './database/client.ts';
import { localAddress } from './database/localAddress.ts';
import { signInFromEnv } from './signIn/settings.ts';

const port = portFromEnv('API_PORT', 8787);
// Only this machine can reach the default. In a container, the API needs 0.0.0.0.
const hostname = process.env['API_HOST'] || '127.0.0.1';

// On a developer's machine this must never be a hosted database, so a server that is meant to use
// one has to say so.
const url = process.env['DATABASE_URL'];
const anywhere = process.env['ALLOW_REMOTE_DATABASE'] === 'true';
const database = url ? openDatabase(anywhere ? url : localAddress(url)) : undefined;

const signIn = signInFromEnv(process.env);
const app = createApp({ commit: process.env['COMMIT_SHA'], database, signIn });
serve({ fetch: app.fetch, hostname, port }, ({ address }) => {
  console.log(`API listening on ${address}, port ${port}`);
});
