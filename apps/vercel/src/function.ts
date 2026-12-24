// The API as one Vercel function. Vercel calls the default export with Node's request and response.
import { createApp } from '@bot-arena/api/app';
import { openDatabase } from '@bot-arena/api/database';
import { signInFromEnv } from '@bot-arena/api/sign-in-settings';
import { getRequestListener } from '@hono/node-server';

// Only production has this address and Google's settings (see docs/production.md).
const url = process.env['DATABASE_URL'];

export default getRequestListener(
  createApp({
    commit: process.env['VERCEL_GIT_COMMIT_SHA'],
    database: url ? openDatabase(url) : undefined,
    signIn: signInFromEnv(process.env),
  }).fetch,
);
