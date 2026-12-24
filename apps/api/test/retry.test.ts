// Ranking through the API's addresses: what starts it, what an owner sees, and retrying it.
import { randomUUID } from 'node:crypto';
import { versionSchema } from '@bot-arena/contracts';
import { sql } from 'drizzle-orm';
import { expect } from 'vitest';
import { addPlayer, audit, readRun } from './rankingTest.ts';
import { signInTest as it } from './signInTest.ts';
import type { Browser, World } from './signInTest.ts';
import { finishRuns, join, stored, submission, submit } from './versionsTest.ts';

const versionIn = async (response: Response) => versionSchema.parse(await response.json());
const read = (browser: Browser, id: string) => browser.request(`/api/versions/${id}`);
const retry = (browser: Browser, id: string, init: RequestInit = {}) =>
  browser.request(`/api/versions/${id}/retry`, { method: 'POST', ...init });

/** Does what the API left for after its responses. */
async function work(world: World) {
  const all = world.work.splice(0);
  await Promise.all(all.map((run) => run()));
  return all.length;
}

it('a submission is answered at once and ranked afterwards', async ({
  world,
  database: { db },
}) => {
  const rivals = [await addPlayer(db), await addPlayer(db)];
  const browser = await join(world, '1');
  const { id, ranking } = await versionIn(await submit(browser));
  expect(ranking).toMatchObject({ status: 'ranking', matchesTotal: null });
  expect(await work(world)).toBe(1);

  const text = await (await read(browser, id)).text();
  const after = versionSchema.parse(JSON.parse(text));
  if (after.ranking.status !== 'ranked') throw new Error('It is not ranked.');
  expect(after.ranking).toMatchObject({ matchesPlayed: 20, ratingBefore: 1200 });
  const opponents = after.ranking.series.map(({ opponent }) => opponent.id);
  expect(opponents.sort()).toEqual(rivals.map((rival) => rival.id).sort());
  // The opponents' bots, scripts and seeds are in no answer.
  expect(text).not.toMatch(/Secret bot|seed|radar/);
  // There is nothing left to do.
  expect(await work(world)).toBe(0);
  await audit(db);
  expect(world.logged()).toBe('');
});

it('a run whose process died goes on when its player looks or submits again', async ({
  world,
  database: { db },
}) => {
  await addPlayer(db);
  for (const [account, look] of [
    ['1', read],
    ['2', (browser: Browser) => submit(browser)],
  ] as const) {
    const browser = await join(world, account);
    const { id } = await versionIn(await submit(browser));
    world.work.length = 0;
    await db.execute(sql`update ranking_runs set worker = gen_random_uuid(), attempts = 1
      where status = 'ranking'`);
    // Someone may still be working on it.
    await look(browser, id);
    await work(world);
    expect(await readRun(db, id)).toMatchObject({ status: 'ranking', attempts: 1 });

    await db.execute(sql`update ranking_runs set heartbeat_at = now() - interval '21 seconds'
      where status = 'ranking'`);
    await look(browser, id);
    await work(world);
    expect(await readRun(db, id)).toMatchObject({ status: 'ranked' });
  }
});

it('looking at a run that someone is working on starts nothing, however often', async ({
  world,
  database: { db },
}) => {
  const browser = await join(world, '1');
  const { id } = await versionIn(await submit(browser));
  world.work.length = 0;
  for (let round = 0; round < 5; round += 1) {
    await Promise.all(Array.from({ length: 20 }, () => read(browser, id)));
    expect((await submit(browser)).status).toBe(409);
    expect((await retry(browser, id)).status).toBe(409);
  }
  expect(world.work).toHaveLength(0);
  expect(await readRun(db, id)).toMatchObject({ status: 'ranking', attempts: 0, worker: null });
});

it('only the owner can retry, and only the active version after it failed', async ({
  world,
  database: { db },
}) => {
  await addPlayer(db);
  const owner = await join(world, '1');
  const other = await join(world, '2');
  const answer = async (response: Response) => [response.status, await response.json()];
  const { id } = await versionIn(await submit(owner));
  expect(await answer(await retry(owner, id))).toEqual([409, { error: 'not-retryable' }]);

  await finishRuns(db);
  world.work.length = 0;
  for (const one of [id, randomUUID()]) {
    expect(await answer(await retry(world.browser(), one))).toEqual([401, { error: 'signed-out' }]);
    expect(await answer(await retry(other, one))).toEqual([404, { error: 'not-found' }]);
  }
  const elsewhere = { headers: { 'sec-fetch-site': 'cross-site' } };
  expect(await answer(await retry(owner, id, elsewhere))).toEqual([403, { error: 'cross-site' }]);
  for (const wrong of ['x', id.toUpperCase(), `${id}%00`, '..%2f..']) {
    expect(await answer(await retry(owner, wrong))).toMatchObject([
      400,
      { error: 'invalid-request' },
    ]);
  }
  expect(world.work).toHaveLength(0);
  expect(await readRun(db, id)).toMatchObject({ status: 'failed' });

  // An older version can't, and this doesn't tell anyone else that it exists.
  const next = await versionIn(await submit(owner));
  await finishRuns(db);
  world.work.length = 0;
  expect(await answer(await retry(owner, id))).toEqual([409, { error: 'not-retryable' }]);
  expect(await answer(await retry(other, id))).toEqual([404, { error: 'not-found' }]);

  const response = await retry(owner, next.id);
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(await versionIn(response)).toEqual({
    ...{ id: next.id, number: 2, active: true, ...submission },
    ranking: { status: 'ranking', matchesPlayed: 0, matchesTotal: null, series: [] },
  });
  expect(await work(world)).toBe(1);
  expect(await versionIn(await read(owner, next.id))).toMatchObject({
    ranking: { status: 'ranked' },
  });
  expect(await answer(await retry(owner, next.id))).toEqual([409, { error: 'not-retryable' }]);
  expect(world.logged()).toBe('');
});

it('two retries at the same moment start it once and use up no submission', async ({
  world,
  database: { db },
}) => {
  await addPlayer(db);
  const owner = await join(world, '1');
  const { id } = await versionIn(await submit(owner));
  world.work.length = 0;
  await finishRuns(db);
  const statuses = (await Promise.all([retry(owner, id), retry(owner, id), retry(owner, id)])).map(
    ({ status }) => status,
  );
  expect(statuses.sort()).toEqual([200, 409, 409]);
  expect(await work(world)).toBe(1);
  expect(await readRun(db, id)).toMatchObject({ status: 'ranked' });
  await audit(db);
  expect(await stored(db)).toHaveLength(2);
});

it('a retry and a new submission at the same moment leave one version being ranked', async ({
  world,
  database: { db },
}) => {
  await addPlayer(db);
  const owner = await join(world, '1');
  const { id } = await versionIn(await submit(owner));
  await finishRuns(db);
  const [retried, submitted] = await Promise.all([retry(owner, id), submit(owner)]);
  // Whichever came first, the other one is refused.
  expect([
    [200, 409],
    [409, 201],
  ]).toContainEqual([retried.status, submitted.status]);
  const { rows } = await db.execute(sql`select from ranking_runs where status = 'ranking'`);
  expect(rows).toHaveLength(1);
});

it('trying again and again is stopped after 30 times a minute', async ({ world, database }) => {
  const owner = await join(world, '1');
  const { id } = await versionIn(await submit(owner));
  // One copy of the API for all, since each counts for itself.
  const { createApp } = await import('../src/app.ts');
  const app = createApp(world.options);
  const cookie = [...owner.cookies].map((one) => one.join('=')).join('; ');
  const headers = { cookie, 'sec-fetch-site': 'same-origin' };
  const statuses = [];
  for (let index = 0; index < 31; index += 1) {
    const url = `https://arena.example/api/versions/${id}/retry`;
    statuses.push((await app.request(url, { method: 'POST', headers })).status);
  }
  expect(statuses).toEqual([...Array.from({ length: 30 }, () => 409), 429]);
  expect(await readRun(database.db, id)).toMatchObject({ status: 'ranking' });
});
