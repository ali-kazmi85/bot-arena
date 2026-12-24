import { test } from 'vitest';
import { openDatabase } from '../src/database/client.ts';
import type { Database } from '../src/database/client.ts';
import { applyMigrations } from '../src/database/migrations.ts';
import { postgres, withDatabase } from './database.ts';

export interface TestDatabase extends Pick<Database, 'db' | 'transaction'> {
  /** For a second connection, with `connect`. */
  url: string;
}

/** To add fixtures to. It has to end with the same `skipIf`. */
export const baseDatabaseTest = test.extend<{
  $file: { template: string };
  $test: { database: TestDatabase };
}>({
  // The migrations run once for each file, and its tests get copies. Running them for each test was
  // most of the work of a test run, and a third of its connections.
  template: [
    // Vitest requires the first argument to be a destructuring pattern.
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      await withDatabase(async (url) => {
        await applyMigrations(url);
        await use(new URL(url).pathname.slice(1));
      });
    },
    { scope: 'file' },
  ],
  database: async ({ template }, use) => {
    await withDatabase(
      async (url) => {
        const { db, transaction, close } = openDatabase(url);
        try {
          await use({ db, transaction, url });
        } finally {
          await close();
        }
      },
      { template },
    );
  },
});

/**
 * A test with a database of its own, which has this project's tables and nothing in them:
 *
 *     databaseTest('stores a player', async ({ database }) => {
 *       await database.db.insert(players).values({ googleSubject: '1' });
 *     });
 *
 * It's skipped without a DATABASE_URL, except in CI, where that is an error.
 */
export const databaseTest = baseDatabaseTest.skipIf(postgres === undefined);
