import { randomUUID } from 'node:crypto';
import { Client } from 'pg';

/**
 * A local Postgres that tests can create databases in, or undefined if there is none. CI always
 * has one, so tests that need it can't be left out there unnoticed.
 */
export const postgres = readAddress(process.env['DATABASE_URL']);

function readAddress(url: string | undefined): string | undefined {
  if (!url) {
    if (process.env['CI']) throw new Error('DATABASE_URL must be set in CI.');
    return undefined;
  }
  if (!['localhost', '127.0.0.1'].includes(URL.parse(url)?.hostname ?? '')) {
    throw new Error('Tests only use a DATABASE_URL on localhost.');
  }
  return url;
}

export async function connect(url: string): Promise<Client> {
  const client = new Client({ connectionString: url });
  await client.connect();
  return client;
}

/** Creates an empty database, runs `use` with its address, and removes it. */
export async function withDatabase(use: (url: string) => Promise<void>): Promise<void> {
  if (postgres === undefined) throw new Error('Set DATABASE_URL to a local Postgres.');
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  const url = new URL(postgres);
  url.pathname = name;
  const admin = await connect(postgres);
  try {
    await admin.query(`create database ${name}`);
    try {
      await use(url.href);
    } finally {
      await admin.query(`drop database ${name} with (force)`);
    }
  } finally {
    await admin.end();
  }
}
