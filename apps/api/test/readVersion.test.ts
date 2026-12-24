import { randomUUID } from 'node:crypto';
import { MATCHES_PER_SERIES, versionSchema } from '@bot-arena/contracts';
import type { BotId, Outcome } from '@bot-arena/contracts';
import { apiExamples } from '@bot-arena/contracts/fixtures';
import { eq } from 'drizzle-orm';
import { describe, expect } from 'vitest';
import { createApp } from '../src/app.ts';
import type { Database } from '../src/database/client.ts';
import { matches, players, rankingRuns, series, versions } from '../src/database/schema.ts';
import { signInTest as it } from './signInTest.ts';
import type { Browser } from './signInTest.ts';
import { finishRuns, join, script, submission, submit } from './versionsTest.ts';

const read = (browser: Browser, id: string) => browser.request(`/api/versions/${id}`);
const idOf = async (response: Response) => versionSchema.parse(await response.json()).id;
const rankingOf = async (response: Response) => versionSchema.parse(await response.json()).ranking;

/** Everything of an answer that someone could compare. */
const all = async (response: Response) => ({
  status: response.status,
  headers: [...response.headers],
  body: await response.text(),
});

describe('someone else', () => {
  it('can’t tell another player’s version from one that doesn’t exist', async ({
    world,
    database: { db },
  }) => {
    const owner = await join(world, '1');
    const old = await idOf(await submit(owner));
    await finishRuns(db);
    const active = await idOf(await submit(owner));
    const other = await join(world, '2');
    await submit(other);

    const missing = await all(await read(other, randomUUID()));
    expect(missing.status).toBe(404);
    expect(missing.body).toBe('{"error":"not-found"}');
    expect(Object.fromEntries(missing.headers)['cache-control']).toBe('no-store');
    for (const id of [old, active]) expect(await all(await read(other, id))).toEqual(missing);

    const visitor = await all(await read(world.browser(), randomUUID()));
    expect(visitor.status).toBe(401);
    expect(visitor.body).toBe('{"error":"signed-out"}');
    expect(Object.fromEntries(visitor.headers)['cache-control']).toBe('no-store');
    for (const id of [old, active, 'x', active.toUpperCase()]) {
      expect(await all(await read(world.browser(), id))).toEqual(visitor);
    }
    // The owner still can, and both are there.
    for (const id of [old, active]) expect((await read(owner, id)).status).toBe(200);
    expect(world.logged()).toBe('');
  });

  it('and the owner get one answer for an ID that can’t be one', async ({ world }) => {
    const owner = await join(world, '1');
    const id = await idOf(await submit(owner));
    const other = await join(world, '2');
    const wrong = [
      id.toUpperCase(),
      id.slice(1),
      `${id}0`,
      `{${id}}`,
      id.replaceAll('-', ''),
    ].concat(
      [
        '1',
        'x'.repeat(5_000),
        "'--",
        '%00',
        '%0a',
        '%F0%9F%A4%96',
        '%ff',
        '%20',
        '..%2f..',
        'null',
      ],
      [`${id}%0a`, `${id}%00`, randomUUID().replace(/^(.{14})4/, '$17')],
    );
    for (const text of wrong) {
      const answers = await Promise.all(
        [owner, other].map(async (one) => all(await read(one, text))),
      );
      expect(answers[0], text).toEqual(answers[1]);
      expect(answers[0]?.status).toBe(400);
      expect(answers[0]?.body).toBe(
        '{"error":"invalid-request","issues":[{"part":"params","path":["id"],"problem":"invalid"}]}',
      );
    }
    expect(world.logged()).toBe('');
  });

  it('gets nothing from a site without ranked play', async () => {
    const app = createApp();
    for (const [method, path] of [
      ['GET', `/api/versions/${randomUUID()}`],
      ['POST', '/api/versions'],
    ] as const) {
      const response = await app.request(path, { method });
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: 'signed-out' });
    }
  });

  it('learns nothing from an error in the database', async ({ world, database: { db } }) => {
    const owner = await join(world, '1');
    const id = await idOf(await submit(owner));
    await db.execute('alter table ranking_runs rename to gone');
    const response = await read(owner, id);
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'internal' });
    expect(world.logged()).toBe('API: GET /api/versions/:id failed (42P01).');
  });
});

describe('the ranking of a version', () => {
  const example = apiExamples.getVersion.success.find(({ ranking }) => ranking.status === 'ranked');

  /** Stores the series of the contract's example, which are those of `06-ranked-result.png`. */
  async function rank(db: Database['db'], versionId: string) {
    if (example?.ranking.status !== 'ranked') throw new Error('The example has changed.');
    const [version] = await db
      .select({ playerId: versions.playerId })
      .from(versions)
      .where(eq(versions.id, versionId));
    if (!version) throw new Error('There is no such version.');
    const stored = [];
    for (const [index, one] of example.ranking.series.entries()) {
      const { opponent } = one;
      const [player] = await db
        .insert(players)
        .values({ googleSubject: `opponent-${index}`, name: opponent.name })
        .returning({ id: players.id });
      if (!player) throw new Error('The opponent is not there.');
      const [played] = await db
        .insert(versions)
        .values({ playerId: player.id, number: 1, botName: 'Secret', script, active: true })
        .returning({ id: versions.id });
      if (!played) throw new Error('The opponent has no version.');
      const [added] = await db
        .insert(series)
        .values({
          ...{ versionId, playerId: version.playerId, position: index + 1 },
          ...{ opponentId: player.id, opponentVersionId: played.id },
        })
        .returning({ id: series.id });
      if (!added) throw new Error('The series is not there.');
      const seriesId = added.id;
      stored.push({ ...one, seriesId, opponent: { ...opponent, id: player.id } });
    }
    return { ranking: example.ranking, stored };
  }

  const seedOf = (index: number) => index.toString(16).padStart(6, '0');

  /** Stores a series' matches as played. The version is bot A in every other one. */
  async function play(db: Database['db'], seriesId: string, outcomes: Outcome[]) {
    const rows = outcomes.map((outcome, index) => {
      const playerBot: BotId = index % 2 === 0 ? 'A' : 'B';
      const other: BotId = index % 2 === 0 ? 'B' : 'A';
      return {
        ...{ seriesId, position: index + 1, seed: seedOf(index), mapId: 'arena-1' },
        ...{ engineVersion: '1', playerBot, playedAt: new Date(), turns: 9 },
        ...{ reason: 'destroyed' as const, logHash: 'a'.repeat(64) },
        winner: outcome === 'draw' ? null : outcome === 'win' ? playerBot : other,
      };
    });
    // Backwards, so that nothing depends on the order in the table.
    return db.insert(matches).values(rows.reverse()).returning({ id: matches.id });
  }

  it('shows its progress and then its results', async ({ world, database: { db } }) => {
    const owner = await join(world, '1');
    const versionId = await idOf(await submit(owner));
    const ranking = async () => rankingOf(await read(owner, versionId));
    const { ranking: result, stored } = await rank(db, versionId);
    expect(await ranking()).toEqual({
      status: 'ranking',
      matchesPlayed: 0,
      matchesTotal: 50,
      series: [],
    });

    const shown = [];
    for (const [index, one] of stored.entries()) {
      const outcomes = one.matches.map(({ outcome }) => outcome);
      const ids = (await play(db, one.seriesId, outcomes)).map(({ id }) => id).reverse();
      const matchesPlayed = (index + 1) * MATCHES_PER_SERIES;
      // Played, but it doesn't count yet.
      expect(await ranking()).toMatchObject({ matchesPlayed, matchesTotal: 50, series: shown });
      // Off by less than what rounding removes.
      await db
        .update(series)
        .set({
          finishedAt: new Date(),
          opponentRating: one.opponentRating + 0.4,
          ratingChange: one.ratingChange - 0.04,
        })
        .where(eq(series.id, one.seriesId));
      shown.push({
        ...{ opponent: one.opponent, opponentRating: one.opponentRating },
        ...{ points: one.points, ratingChange: one.ratingChange },
        matches: one.matches.map(({ outcome }, at) => ({ id: ids[at], outcome })),
      });
      expect(await ranking()).toMatchObject({ matchesPlayed, series: shown });
    }

    const isRun = eq(rankingRuns.versionId, versionId);
    await db.update(rankingRuns).set({ status: 'failed' }).where(isRun);
    expect(await ranking()).toEqual({ status: 'failed', series: shown });
    await db
      .update(rankingRuns)
      .set({ status: 'ranked', ratingBefore: 1200.4, ratingAfter: 1219.5, rank: 9 })
      .where(isRun);
    expect(await ranking()).toEqual({ ...result, series: shown });

    const me = await (await owner.request('/api/me')).json();
    expect(me).toMatchObject({ activeVersion: { id: versionId, status: 'ranked' } });
    // Nothing of an opponent but what everyone sees.
    expect(await (await read(owner, versionId)).text()).not.toContain('Secret');
  });

  it('of an old version stays, and it isn’t active any more', async ({
    world,
    database: { db },
  }) => {
    const owner = await join(world, '1');
    const id = await idOf(await submit(owner));
    await finishRuns(db);
    await submit(owner);
    expect(await (await read(owner, id)).json()).toEqual({
      ...{ id, number: 1, ...submission, active: false },
      ranking: { status: 'failed', series: [] },
    });
  });
});
