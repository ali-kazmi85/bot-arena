// `pnpm db:migrate`: brings the local database in DATABASE_URL up to date.
import { localAddress } from './localAddress.ts';
import { updateDatabase } from './migrations.ts';

try {
  await updateDatabase(localAddress(process.env['DATABASE_URL']));
  console.log('The database is up to date.');
} catch (error) {
  console.error(error instanceof Error ? error.message : 'unknown error');
  process.exitCode = 1;
}
