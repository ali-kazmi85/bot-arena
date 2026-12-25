// Who gets what, for every endpoint there is, by the contract's own rules.
import { randomUUID } from 'node:crypto';
import { apiErrors, endpoints } from '@bot-arena/contracts';
import type { Access, ApiErrorCode, EndpointName } from '@bot-arena/contracts';
import { sql } from 'drizzle-orm';
import { expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { openDatabase } from '../src/database/client.ts';
import { updateDatabase } from '../src/database/migrations.ts';
import { all, work } from './matchesTest.ts';
import { signInTest } from './signInTest.ts';
import type { Browser } from './signInTest.ts';
import { finishRuns, join, stored, submission, submit } from './versionsTest.ts';

const OWNER = '1';
const OTHER = '2';
const SECRET = 'Nobody else may see this';

interface Stage {
  /** Someone's own bot was in this match, against `OTHER`'s, and ran this version. */
  match: string;
  bot: 'A' | 'B';
  version: string;
  player: string;
  /** A match in which `builtIn` was a built-in bot. */
  builtInMatch: string;
  builtIn: 'A' | 'B';
}

interface Case {
  path: (stage: Stage, who: Browser) => string | Promise<string>;
  body?: () => unknown;
  /** Of `path`, for someone who owns nothing of it. For `owner-or-built-in`. */
  builtInPath?: (stage: Stage) => string;
}

/** A request for each endpoint that its owner may make. A new endpoint needs one too. */
const cases: Record<EndpointName, Case> = {
  signIn: { path: () => '/api/auth/sign-in/google' },
  signInCallback: { path: async (_, who) => who.answer(await who.start(), randomUUID()) },
  signOut: { path: () => '/api/auth/sign-out' },
  getMe: { path: () => '/api/me' },
  setName: { path: () => '/api/me/name', body: () => ({ name: `n${randomUUID().slice(0, 8)}` }) },
  getVersion: { path: ({ version }) => `/api/versions/${version}` },
  // Before submitting, because only the latest version can be retried.
  retryRanking: { path: ({ version }) => `/api/versions/${version}/retry` },
  submitVersion: { path: () => '/api/versions', body: () => submission },
  listMatches: { path: ({ player }) => `/api/matches?player=${player}` },
  getMatch: { path: ({ match }) => `/api/matches/${match}` },
  getTrace: {
    path: ({ match, bot }) => `/api/matches/${match}/trace?bot=${bot}`,
    builtInPath: ({ builtInMatch, builtIn }) => `/api/matches/${builtInMatch}/trace?bot=${builtIn}`,
  },
  getLeaderboard: { path: () => '/api/leaderboard' },
};

/** The error that each rule has for a visitor and for another player. `null` is a success. */
const rules: Record<Access, Record<'visitor' | 'other', ApiErrorCode | null>> = {
  public: { visitor: null, other: null },
  'signed-in': { visitor: 'signed-out', other: null },
  owner: { visitor: 'signed-out', other: 'not-found' },
  'owner-or-built-in': { visitor: 'signed-out', other: 'not-your-bot' },
};

it('every endpoint is in the contract and in the test below', () => {
  // Nothing is asked of this database, so it doesn't matter that it isn't there.
  const app = createApp({
    database: openDatabase('postgres://localhost/none'),
  });
  const served = app.routes
    .map(({ method, path }) => `${method} ${path}`)
    .filter((route) => route !== 'GET /api/health');
  // What goes before every request: `noStore`, `refuseCrossSite` and the limits for each visitor. An
  // endpoint for any method is an `ALL` too, so there can't be a fourth.
  const everywhere = served.filter((route) => route === 'ALL /*');
  expect(everywhere).toHaveLength(3);
  const names = Object.keys(endpoints) as EndpointName[];
  const agreed = names.map((name) => `${endpoints[name].method} ${endpoints[name].path}`);
  expect([...new Set(served)].sort()).toEqual([...agreed, 'ALL /*'].sort());
  expect(Object.keys(cases).sort()).toEqual(names.sort());
});

signInTest('every endpoint follows its access rule', async ({ world, database: { db, url } }) => {
  await updateDatabase(url);
  const other = await join(world, OTHER);
  await submit(other);
  await work(world);
  const owner = await join(world, OWNER);
  await submit(owner, { ...submission, botName: SECRET });
  await work(world);
  const { rows } = await db.execute<{ id: string; bot: 'A' | 'B'; opponent: string | null }>(sql`
    select m.id, m.player_bot as bot, o.google_subject as opponent from matches m
    join series s on s.id = series_id join players o on o.id = opponent_id
    join players p on p.id = player_id where p.google_subject = ${OWNER}`);
  const against = (opponent: string | null) => {
    const found = rows.find((row) => row.opponent === opponent);
    if (!found) throw new Error('There is no such match.');
    return found;
  };
  const version = (await stored(db)).find(({ player }) => player === OWNER)?.id ?? '';
  const { id: player } = (await (await owner.request('/api/me')).json()) as { id: string };
  const own = against(OTHER);
  const house = against(null);
  const builtIn = house.bot === 'A' ? 'B' : 'A';
  const stage: Stage = {
    ...{ match: own.id, bot: own.bot, version, player, builtInMatch: house.id, builtIn },
  };
  // So that it can be retried. What was ranked can't change, except by hand.
  await db.execute(sql`alter table ranking_runs disable trigger user`);
  await db.execute(
    sql`update ranking_runs set status = 'failed', rank = null, rating_after = null`,
  );

  for (const [name, { path, body, builtInPath }] of Object.entries(cases)) {
    const { access, method, response } = endpoints[name as EndpointName];
    // The owner last, because what they do can change what there is.
    const people = {
      visitor: [world.browser(), rules[access].visitor],
      other: [other, rules[access].other],
      owner: [owner, null],
    } as const;
    for (const [who, [browser, error]] of Object.entries(people)) {
      const ask = async (path: string) => {
        const init = body && {
          body: JSON.stringify(body()),
          headers: { 'content-type': 'application/json' },
        };
        return all(await browser.request(path, { method, ...init }));
      };
      const check = (answer: Awaited<ReturnType<typeof ask>>, label: string, error: unknown) => {
        const { status, headers } = answer;
        expect(headers, label).toContainEqual(['cache-control', 'no-store']);
        if (error) {
          expect(status, label).toBe(apiErrors[error as ApiErrorCode].status);
          expect(answer.body, label).toBe(JSON.stringify({ error }));
          return;
        }
        expect(status, label).toBe(response.status);
        response.body.parse(answer.body === '' ? null : JSON.parse(answer.body));
        if (who !== 'owner') expect(answer.body, label).not.toContain(SECRET);
        if (access === 'public') expect(answer.body, label).not.toMatch(/script"|trace|botName/);
      };
      check(await ask(await path(stage, browser)), `${name} for the ${who}`, error);
      if (builtInPath) check(await ask(builtInPath(stage)), `a built-in ${name} for ${who}`, null);
      // Signing in as someone else or out is over with the endpoint that does it.
      if (name === 'signOut' || name === 'signInCallback') {
        if (who === 'visitor') browser.cookies.clear();
        else await browser.signIn(who === 'owner' ? OWNER : OTHER);
      }
    }
    // So that a version can be submitted or retried again.
    await finishRuns(db);
  }
  expect(world.logged()).toBe('');
});
