import { addressOf, connect, postgres } from '../../api/test/database.ts';

/** Whether this run has a database. Skip a test that needs one if not: `test.skip(!hasDatabase)`. */
export const hasDatabase = postgres !== undefined;

/**
 * Runs SQL on the database that this run's API uses. All tests of the run share it, so each one
 * should make its own players and never expect a table to be empty.
 */
export async function query(text: string, values: unknown[] = []): Promise<unknown[]> {
  const client = await connect(addressOf(process.env['E2E_DATABASE'] ?? ''));
  try {
    return (await client.query<Record<string, unknown>>(text, values)).rows;
  } finally {
    await client.end();
  }
}
