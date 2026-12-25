// The API on a developer's machine, for `pnpm dev` and the end-to-end tests: `src/server.ts` with
// the fake Google in the same server, so that signing in works without an account or a secret.
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { portFromEnv } from '../../../scripts/port.ts';
import { createApp } from '../src/app.ts';
import { openDatabase } from '../src/database/client.ts';
import { localAddress } from '../src/database/localAddress.ts';
import { createFakeGoogle } from './fakeGoogle.ts';

if (process.env['FAKE_SIGN_IN'] !== 'true') {
  throw new Error('dev/server.ts lets anyone sign in as anyone. `pnpm dev` starts it.');
}
if (process.env['NODE_ENV'] === 'production' || process.env['API_HOST']) {
  throw new Error(
    'The fake Google is only for this machine, so it refuses to start with NODE_ENV=production or an API_HOST. To run the API for others, start src/server.ts.',
  );
}

const port = portFromEnv('API_PORT', 8787);
const webPort = portFromEnv('WEB_PORT', 5173);
const url = process.env['DATABASE_URL'];
const database = url ? openDatabase(localAddress(url)) : undefined;

// A cookie belongs to one of these two names for this machine, so each has a site of its own.
const hosts = ['127.0.0.1', 'localhost'];
const sites = hosts.map((host) => `http://${host}:${webPort}`);
// Not 127.0.0.1, so that to the browser it's another site than the game, as Google is.
const google = createFakeGoogle(`http://localhost:${port}/fake-google`, sites);
const apps = new Map(
  sites.map((site) => [
    new URL(site).host,
    createApp({
      commit: process.env['COMMIT_SHA'],
      database,
      signIn: google.settingsFor(site),
      // Every tab and every test of a run comes from this machine.
      visitorLimits: 'none',
    }),
  ]),
);

const root = new Hono();
root.route('/fake-google', google.app);
root.all('*', (c) => {
  const app = apps.get(c.req.header('host') ?? '') ?? apps.values().next().value;
  return app ? app.fetch(c.req.raw) : c.notFound();
});
// Always this machine alone.
serve({ fetch: root.fetch, hostname: '127.0.0.1', port }, ({ address }) => {
  console.log(`API listening on ${address}, port ${port}, with a fake Google`);
});
