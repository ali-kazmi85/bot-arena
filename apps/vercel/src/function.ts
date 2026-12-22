// The API as one Vercel function. Vercel calls the default export with Node's request and response.
import { createApp } from '@bot-arena/api/app';
import { getRequestListener } from '@hono/node-server';

export default getRequestListener(
  createApp({ commit: process.env['VERCEL_GIT_COMMIT_SHA'] }).fetch,
);
