// The API of an end-to-end run. With a DATABASE_URL it gets a database of its own, which is
// removed when the run ends. Without one there is only what works without a database. Players sign in
// with the fake Google.
import { updateDatabase } from '../../api/src/database/migrations.ts';
import { postgres, withDatabase } from '../../api/test/database.ts';

process.env['FAKE_SIGN_IN'] = 'true';
const startServer = () => import('../../api/dev/server.ts');

if (postgres === undefined) {
  await startServer();
} else {
  // From here on, a signal has to end the wait below, so that the database is removed.
  const stopped = new Promise<void>((resolve) => {
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
      process.on(signal, () => {
        resolve();
      });
    }
  });
  await withDatabase(
    async (url) => {
      await updateDatabase(url);
      process.env['DATABASE_URL'] = url;
      await startServer();
      await stopped;
    },
    { name: process.env['E2E_DATABASE'] },
  );
  process.exit();
}
