// The schema in the code, the migrations and the database they make must all say the same.
import { execFile } from 'node:child_process';
import { cpSync, globSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, describe, expect, it } from 'vitest';
import { applyMigrations } from '../src/database/migrations.ts';
import { connect, postgres, withDatabase } from './database.ts';

const api = resolve(import.meta.dirname, '..');
const temporary = mkdtempSync(join(tmpdir(), 'bot-arena-schema-'));
afterAll(() => {
  rmSync(temporary, { recursive: true, force: true });
});

/** Runs drizzle-kit without its configuration, so that it can't reach a database. */
async function kit(...args: string[]): Promise<string> {
  const schema = ['--dialect', 'postgresql', '--schema', 'src/database/schema.ts'];
  const run = promisify(execFile)('pnpm', ['exec', 'drizzle-kit', ...args, ...schema], {
    cwd: api,
    // A question about a renamed column gets no answer, so it fails instead of waiting.
    timeout: 30_000,
  });
  run.child.stdin?.end();
  return (await run).stdout;
}

/** Whether `pnpm db:generate` would have nothing to add to a copy of the project's migrations. */
async function isUpToDate(change: (snapshot: string) => string = (same) => same) {
  const folder = mkdtempSync(join(temporary, 'migrations-'));
  cpSync(join(api, 'migrations'), folder, { recursive: true });
  const latest = globSync('meta/*_snapshot.json', { cwd: folder }).sort().at(-1) ?? '';
  const snapshot = JSON.stringify(JSON.parse(readFileSync(join(folder, latest), 'utf8')));
  writeFileSync(join(folder, latest), change(snapshot));
  // It reads an absolute path as a relative one.
  const output = await kit('generate', '--out', relative(api, folder));
  // Not whether it wrote a file: when it has a question, it ends without one and without an error.
  return output.includes('No schema changes');
}

/** Longer than `kit` waits, so that a slow run says what it was waiting for. */
const KIT_TEST = 40_000;

describe('the migrations', { timeout: KIT_TEST }, () => {
  // If this fails, run `pnpm db:generate` and commit what it writes.
  it('have everything that is in the schema', async () => {
    expect(await isUpToDate()).toBe(true);
  });

  it.each([
    ['the name of a column', '"rating"', '"score"'],
    ['a rule', '"versions_one_active"', '"versions_active"'],
    ['a condition', '>= 1', '>= 0'],
    ['the type of a column', '"double precision"', '"real"'],
  ])('are found to be out of date if %s differs', async (_what, from, to) => {
    const result = await isUpToDate((snapshot) => {
      expect(snapshot).toContain(from);
      return snapshot.replaceAll(from, to);
    });

    expect(result).toBe(false);
  });
});

/** Everything in the database that a migration can make, and which migrations ran. */
async function contents(url: string) {
  const client = await connect(url);
  const list = async (query: string) =>
    (await client.query<[string]>({ text: query, rowMode: 'array' })).rows.map(([row]) => row);
  try {
    return {
      columns: await list(
        `select concat_ws(' ', table_name, column_name, data_type, datetime_precision, is_nullable, column_default)
         from information_schema.columns where table_schema = 'public' order by 1`,
      ),
      constraints: await list(
        `select concat_ws(' ', conrelid::regclass, conname, pg_get_constraintdef(oid))
         from pg_constraint where connamespace = 'public'::regnamespace order by 1`,
      ),
      indexes: await list(`select indexdef from pg_indexes where schemaname = 'public' order by 1`),
      triggers: await list(
        `select pg_get_triggerdef(oid) from pg_trigger where not tgisinternal order by 1`,
      ),
      functions: await list(
        `select pg_get_functiondef(oid) from pg_proc where pronamespace = 'public'::regnamespace order by 1`,
      ),
      applied: await list(
        `select concat_ws(' ', id, hash, created_at) from drizzle.__drizzle_migrations order by id`,
      ).catch(() => []),
    };
  } finally {
    await client.end();
  }
}

describe.skipIf(postgres === undefined)('with a database', { timeout: KIT_TEST }, () => {
  it('makes every table, and applying the migrations again changes nothing', async () => {
    await withDatabase(async (url) => {
      await applyMigrations(url);
      const first = await contents(url);
      expect(first.applied).toHaveLength(globSync('migrations/*.sql', { cwd: api }).length);
      expect(first.triggers).not.toEqual([]);

      await applyMigrations(url);
      expect(await contents(url)).toEqual(first);
    });
  });

  // Catches a migration that was edited by hand after drizzle-kit wrote it.
  it('makes the same tables as the schema describes', async () => {
    const sql = await kit('export');
    await withDatabase(async (url) => {
      await applyMigrations(url);
      const { columns, constraints, indexes } = await contents(url);
      await withDatabase(async (other) => {
        const client = await connect(other);
        try {
          await client.query(sql);
        } finally {
          await client.end();
        }
        expect(await contents(other)).toMatchObject({ columns, constraints, indexes });
      });
    });
  });
});
