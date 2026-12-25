// The limits for each visitor and for the leaderboard's line, with a database and real requests.
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { setTimeout } from 'node:timers/promises';
import { arena1, leaderboardSchema, matchSchema } from '@bot-arena/contracts';
import { ENGINE_VERSION, playMatch, serializeLog } from '@bot-arena/engine';
import { builtInPrograms } from '@bot-arena/script';
import { createAdaptorServer } from '@hono/node-server';
import { expect } from 'vitest';
import { createApp } from '../src/app.ts';
import type { AppOptions } from '../src/app.ts';
import type { Database } from '../src/database/client.ts';
import { MAX_WAITING } from '../src/leaderboard.ts';
import { VISITOR_LIMITS } from '../src/visitors.ts';
import { connect } from './database.ts';
import { databaseTest as it } from './databaseTest.ts';
import type { TestDatabase } from './databaseTest.ts';
import { addSeries, outcomes, tamper } from './matchesTest.ts';
import { addPlayer } from './rankingTest.ts';

const appOf = ({ db, transaction }: TestDatabase, options: AppOptions = {}) =>
  createApp({
    database: { db, transaction, isReachable: () => Promise.resolve(true) },
    ...options,
  });
/** What the Node server gives with a request that came from this address. */
const from = (remoteAddress: string) => ({ incoming: { socket: { remoteAddress } } });

/** Stores `count` matches, all different and with the logs that they really have. */
async function addMatches(db: Database['db'], count: number): Promise<string[]> {
  const { hunter, sentry } = builtInPrograms;
  const me = await addPlayer(db, { script: hunter });
  const ids: string[] = [];
  while (ids.length < count) {
    const opponent = await addPlayer(db, { script: sentry });
    ids.push(...(await addSeries(db, me, opponent, outcomes(5))));
  }
  // `addSeries` gives every series the same ten seeds.
  const results = Array.from({ length: 10 }, (_, index) => {
    const seed = String(index).padStart(6, '0');
    const scripts = index % 2 === 0 ? { A: hunter, B: sentry } : { A: sentry, B: hunter };
    const { log } = playMatch({ map: arena1, seed, scripts });
    const hash = createHash('sha256').update(serializeLog(log)).digest('hex');
    return { seed, hash, ...log.result };
  });
  const by = (value: (one: (typeof results)[number]) => string) =>
    `case seed ${results.map((one) => `when '${one.seed}' then ${value(one)}`).join(' ')} end`;
  const change = [
    `engine_version = '${ENGINE_VERSION}'`,
    `log_hash = ${by(({ hash }) => `'${hash}'`)}`,
    `winner = ${by(({ winner }) => (winner === null ? 'null' : `'${winner}'`))}`,
    `reason = ${by(({ reason }) => `'${reason}'`)}`,
    `turns = ${by(({ turns }) => String(turns))}`,
  ];
  await tamper(db, 'matches', change.join(', '));
  return ids;
}

it('one client with 500 open requests leaves room for another visitor’s replay', async ({
  database,
}) => {
  const [wanted = '', ...others] = await addMatches(database.db, 501);
  const app = appOf(database);
  const ask = async (id: string, address: string) =>
    app.request(`/api/matches/${id}`, {}, from(address));
  const crowd = others.slice(0, 500).map((id) => ask(id, '203.0.113.7'));
  expect(crowd).toHaveLength(500);
  // While all of those are open.
  const watched = await ask(wanted, '198.51.100.1');
  expect(watched.status).toBe(200);
  expect(matchSchema.parse(await watched.json()).id).toBe(wanted);

  const answers = await Promise.all(crowd);
  const refused = answers.filter(({ status }) => status === 429);
  expect(refused).toHaveLength(500 - VISITOR_LIMITS.open);
  for (const response of refused) {
    expect(await response.json()).toEqual({ error: 'rate-limited' });
    expect(response.headers.get('retry-after')).toBe('2');
  }
  expect(answers.filter(({ status }) => status === 200)).toHaveLength(VISITOR_LIMITS.open);
  // And then the client can go on.
  expect((await ask(wanted, '203.0.113.7')).status).toBe(200);
});

/** Fails if the answer has to wait for the database, which stands still. */
const atOnce = (answer: Promise<Response>) =>
  Promise.race([
    answer,
    setTimeout(5_000).then(() => Promise.reject(new Error('This request had to wait.'))),
  ]);

/** Lets no page of the leaderboard be read until it's called again. */
async function holdLeaderboard({ url }: TestDatabase): Promise<() => Promise<void>> {
  const client = await connect(url);
  await client.query('begin; lock table players in access exclusive mode');
  return () => client.end();
}

it('the leaderboard has a line that ends, and one visitor can’t fill it', async ({ database }) => {
  await addPlayer(database.db);
  expect(VISITOR_LIMITS.open).toBeLessThan(MAX_WAITING);
  const app = appOf(database);
  const ask = async (index: number, signal: AbortSignal | null = null) =>
    app.request('/api/leaderboard', { signal }, from(`203.0.113.${index % 5}`));
  const goOn = await holdLeaderboard(database);
  const leaving = new AbortController();
  // Two are being read, and the others wait. The last ten are gone in a moment.
  const waiting = Array.from({ length: MAX_WAITING + 2 }, (_, index) =>
    ask(index, index < MAX_WAITING - 8 ? null : leaving.signal),
  );
  const refused = await atOnce(ask(0));
  expect(refused.status).toBe(429);
  expect(await refused.json()).toEqual({ error: 'rate-limited' });
  expect(refused.headers.get('retry-after')).toBe('5');

  leaving.abort();
  const inTheirPlace = Array.from({ length: 10 }, (_, index) => ask(index));
  expect((await atOnce(ask(0))).status).toBe(429);
  await goOn();
  for (const response of await Promise.all([...waiting.slice(0, -10), ...inTheirPlace])) {
    expect(response.status).toBe(200);
    expect(leaderboardSchema.parse(await response.json()).total).toBe(1);
  }
});

it('a client that drops its requests gets their places back', async ({ database }) => {
  await addPlayer(database.db);
  const app = appOf(database, { visitorLimits: { open: 6, perMinute: 10_000 } });
  const server = createAdaptorServer({ fetch: app.fetch }) as Server;
  await once(server.listen(0, '127.0.0.1'), 'listening');
  const { port } = server.address() as AddressInfo;
  const ask = (path: string, signal: AbortSignal | null = null) =>
    fetch(`http://127.0.0.1:${port}/api/${path}`, { signal });
  const goOn = await holdLeaderboard(database);
  try {
    const dropped = new AbortController();
    const kept = [ask('leaderboard'), ask('leaderboard')];
    // Until both are being read, so that all the others wait in line.
    await expect
      .poll(async () => {
        const text = `select count(*)::int as count from pg_locks where not granted`;
        const { rows } = await database.db.execute<{ count: number }>(text);
        return rows[0]?.count;
      })
      .toBe(2);
    const others = Array.from({ length: 4 }, () => ask('leaderboard', dropped.signal));
    await expect.poll(async () => (await ask('nope')).status).toBe(429);
    dropped.abort();
    for (const { status } of await Promise.allSettled(others)) expect(status).toBe('rejected');
    // Although the leaderboard still stands still.
    await expect.poll(async () => (await ask('nope')).status).toBe(404);
    kept.push(ask('leaderboard'));
    await goOn();
    for (const response of await Promise.all(kept)) {
      expect(response.status).toBe(200);
      await response.arrayBuffer();
    }
  } finally {
    server.closeAllConnections();
    await once(server.close(), 'close');
  }
});

it('a request that fails gives its place back too', async ({ database }) => {
  const app = appOf(database, { visitorLimits: { open: 1, perMinute: 1000 } });
  const ask = async () => app.request('/api/leaderboard', {}, from('203.0.113.7'));
  await database.db.execute('alter table players rename to gone');
  for (let times = 0; times < 3; times += 1) expect((await ask()).status).toBe(500);
});
