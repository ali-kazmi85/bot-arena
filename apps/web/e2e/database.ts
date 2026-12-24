import { addressOf, connect, postgres } from '../../api/test/database.ts';

/** Whether this run has a database. Skip a test that needs one if not: `test.skip(!hasDatabase)`. */
export const hasDatabase = postgres !== undefined;

/**
 * Runs SQL on the database that this run's API uses. All tests of the run share it, so each one
 * should make its own players and never expect a table to be empty. A ranking of another test can
 * also choose those players as opponents. Anything that takes several statements needs `together`.
 */
export const query: Query = (text, values) => connected((run) => run(text, values));

export type Query = (text: string, values?: unknown[]) => Promise<unknown[]>;

/** Runs several statements as one transaction, as the API does, so that nobody sees half of it. */
export const together = <Result>(use: (run: Query) => Promise<Result>): Promise<Result> =>
  connected(async (run) => {
    await run('begin');
    // Without a commit, closing the connection undoes all of it.
    const result = await use(run);
    await run('commit');
    return result;
  });

async function connected<Result>(use: (run: Query) => Promise<Result>): Promise<Result> {
  const client = await connect(addressOf(process.env['E2E_DATABASE'] ?? ''));
  try {
    return await use(
      async (text, values = []) => (await client.query<Record<string, unknown>>(text, values)).rows,
    );
  } finally {
    await client.end();
  }
}
