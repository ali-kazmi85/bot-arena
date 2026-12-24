import type { Program } from '@bot-arena/contracts';
import { sql } from 'drizzle-orm';
import type { Database } from '../src/database/client.ts';
import { connect } from './database.ts';
import { Browser } from './signInTest.ts';
import type { World } from './signInTest.ts';

type Db = Pick<Database['db'], 'execute'>;

export const script: Program = {
  astVersion: 1,
  body: [{ id: 1, type: 'loop', count: null, body: [{ id: 2, type: 'shoot' }] }],
};
export const submission = { botName: 'My first bot', script };

/** A signed-in player with a display name. */
export async function join(world: World, account: string): Promise<Browser> {
  const browser = world.browser();
  await browser.signIn(account);
  const response = await browser.setName(`player_${account}`);
  if (response.status !== 200) {
    throw new Error(`The player has no name (${response.status}). ${world.logged()}`);
  }
  return browser;
}

export const send = (
  browser: Browser,
  body: NonNullable<RequestInit['body']>,
  type = 'application/json',
) =>
  browser.request('/api/versions', {
    method: 'POST',
    body,
    headers: { 'content-type': type },
    duplex: 'half',
  });

export const submit = (browser: Browser, body: unknown = submission) =>
  send(browser, JSON.stringify(body));

/** The same player at another copy of the API, or one with other settings. */
export function elsewhere(browser: Browser, world: World, options: Partial<World['options']>) {
  const other = new Browser({ ...world, options: { ...world.options, ...options } });
  for (const [name, value] of browser.cookies) other.cookies.set(name, value);
  return other;
}

/** Ends every run that is under way, without ranking it. A player can then submit again. */
export const finishRuns = (db: Db) =>
  db.execute(sql`update ranking_runs set status = 'failed' where status = 'ranking'`);

/** Gives a player this many more versions, submitted at `at` and ranked already. */
export async function addUsed(db: Db, account: string, count: number, at: string): Promise<void> {
  await db.execute(sql`
    with player as (select id from players where google_subject = ${account}),
      added as (
        insert into versions (player_id, number, bot_name, script, active, created_at)
        select id, n + (select count(*) from versions where player_id = id), 'Old bot',
          '{"astVersion":1,"body":[]}', false, ${at}::timestamptz
        from player, generate_series(1, ${count}::int) n
        returning id)
    insert into ranking_runs (version_id, status) select id, 'failed' from added`);
}

export interface StoredVersion extends Record<string, unknown> {
  id: string;
  /** Their account at the fake Google. */
  player: string;
  number: number;
  active: boolean;
  created: string;
  status: string | null;
}

/** Every version there is, by player and number. */
export async function stored(db: Db): Promise<StoredVersion[]> {
  const { rows } = await db.execute<StoredVersion>(sql`
    select v.id, google_subject as player, number, active, status,
      to_char(v.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as created
    from versions v join players p on p.id = player_id
    left join ranking_runs on version_id = v.id
    order by google_subject, number`);
  return rows;
}

/**
 * Stops the database's clock, as the API sees it, at a time that can be changed. A function with
 * the same name goes before Postgres's own, for connections that are opened from now on, so call
 * this before anything else uses the database.
 */
export async function controlClock(url: string, at: string) {
  const client = await connect(url);
  try {
    await client.query(`
      create table test_clock (now timestamptz);
      create function public.clock_timestamp() returns timestamptz language sql volatile
        as 'select now from public.test_clock';
      do $$ begin
        execute format('alter database %I set search_path = public, pg_catalog', current_database());
      end $$`);
    await client.query('insert into test_clock values ($1)', [at]);
  } finally {
    await client.end();
  }
}

export const setClock = (db: Db, at: string) =>
  db.execute(sql`update test_clock set now = ${at}::timestamptz`);
