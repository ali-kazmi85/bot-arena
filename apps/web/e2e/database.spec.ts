import { expect, test } from '@playwright/test';
import { hasDatabase, query } from './database.ts';

test('a run with a database has the tables in it', async () => {
  test.skip(!hasDatabase, 'DATABASE_URL is not set');
  const [player] = await query(
    `insert into players (google_subject, name) values ('database-spec', 'database-spec') returning rating`,
  );
  expect(player).toEqual({ rating: 1200 });
});
