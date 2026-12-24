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
export const baseDatabaseTest = test.extend<{ database: TestDatabase }>({
  // Vitest requires the first argument to be a destructuring pattern.
  // eslint-disable-next-line no-empty-pattern
  database: async ({}, use) => {
    await withDatabase(async (url) => {
      await applyMigrations(url);
      const { db, transaction, close } = openDatabase(url);
      try {
        await use({ db, transaction, url });
      } finally {
        await close();
      }
    });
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
