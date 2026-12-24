import { defineConfig } from 'drizzle-kit';
import { localAddress } from './src/database/localAddress.ts';

// Every drizzle-kit command starts by reading this file, so all of them refuse a DATABASE_URL that
// isn't on this machine. The exception is a command that is given `--url` instead: don't do that.
const url = process.env['DATABASE_URL'];

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/database/schema.ts',
  out: './migrations',
  // Writing a migration needs no database.
  ...(url ? { dbCredentials: { url: localAddress(url) } } : {}),
});
