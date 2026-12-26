// Wins, draws and losses on the leaderboard (#138), and pages from before there were any.
import {
  idSchema,
  leaderboardSchema,
  playerSchema,
  rankSchema,
  ratingSchema,
  RECORD_HEADER,
} from '@bot-arena/contracts';
import type { MatchRecord, Outcome } from '@bot-arena/contracts';
import { eq } from 'drizzle-orm';
import { expect } from 'vitest';
import { z } from 'zod';
import { createApp } from '../src/app.ts';
import { updateDatabase } from '../src/database/migrations.ts';
import { matches, players, rankingRuns, series, versions } from '../src/database/schema.ts';
import { databaseTest as it } from './databaseTest.ts';
import type { TestDatabase } from './databaseTest.ts';
import { addSeries, outcomes } from './matchesTest.ts';
import { addPlayer } from './rankingTest.ts';

const asking = { [RECORD_HEADER.name]: RECORD_HEADER.value };

async function read(
  { db, transaction }: TestDatabase,
  headers: Record<string, string> = asking,
): Promise<unknown> {
  const app = createApp({
    database: { db, transaction, isReachable: () => Promise.resolve(true) },
  });
  const response = await app.request('/api/leaderboard?pageSize=50', { headers });
  expect(response.status).toBe(200);
  return response.json();
}

/** Each player's numbers, by ID. */
async function recordsOf(database: TestDatabase) {
  const { entries } = leaderboardSchema.parse(await read(database));
  return new Map(
    entries.map(({ player, seriesPlayed, winRate, record }) => [
      player.id,
      { seriesPlayed, winRate, record },
    ]),
  );
}

/** Another version of a player's bot, in place of the one before. */
async function nextVersion({ db }: TestDatabase, playerId: string) {
  const [old] = await db.select().from(versions).where(eq(versions.playerId, playerId));
  if (!old) throw new Error('There is no version.');
  await db.update(versions).set({ active: false }).where(eq(versions.playerId, playerId));
  const [added] = await db
    .insert(versions)
    .values({ playerId, number: 2, active: true, botName: 'Second', script: old.script })
    .returning({ id: versions.id });
  if (!added) throw new Error('The version is not there.');
  return { id: playerId, versionId: added.id };
}

/** What a page from before #138 takes for an answer. It's a copy, so that it stays as it was. */
const oldEntrySchema = z.strictObject({
  rank: rankSchema,
  player: playerSchema,
  rating: ratingSchema,
  seriesPlayed: z.int().min(0),
  winRate: z.int().min(0).max(100).nullable(),
  latestMatchId: idSchema.nullable(),
});
const oldBoardSchema = z.strictObject({
  ...{ page: z.int(), pageSize: z.int(), total: z.int() },
  entries: z.array(oldEntrySchema),
});

it('gives a page that is already open exactly what it knows', async ({ database }) => {
  const { db, url } = database;
  await updateDatabase(url);
  const [a, b] = [await addPlayer(db), await addPlayer(db)];
  await addSeries(db, a, b, outcomes(2, 5));
  const { name, value } = RECORD_HEADER;
  for (const headers of [
    ...[{}, { [name]: '' }, { [name]: 'other' }, { [name]: `${value}, ${value}` }],
    ...[{ [name]: value.toUpperCase() }, { [name]: 'x'.repeat(5_000) }, { [name]: 'r%C3%A9cord' }],
  ]) {
    const { entries } = oldBoardSchema.parse(await read(database, headers));
    expect(entries).toHaveLength(5);
  }
  // It refuses the whole answer for one new field. So the page has to ask for it.
  expect(oldBoardSchema.safeParse(await read(database)).success).toBe(false);
});

it('counts a draw as a draw, for both players', async ({ database }) => {
  const { db } = database;
  const [a, b, c] = [await addPlayer(db), await addPlayer(db), await addPlayer(db)];
  await addSeries(db, a, b, outcomes(2, 7));
  expect(await recordsOf(database)).toEqual(
    new Map([
      [a.id, { seriesPlayed: 1, winRate: 20, record: { win: 2, draw: 7, loss: 1 } }],
      [b.id, { seriesPlayed: 1, winRate: 10, record: { win: 1, draw: 7, loss: 2 } }],
      [c.id, { seriesPlayed: 0, winRate: null, record: { win: 0, draw: 0, loss: 0 } }],
    ]),
  );
});

it('counts the same matches as the public lists: all versions, both roles, built-in bots, and no unfinished series', async ({
  database,
}) => {
  const { db, url } = database;
  await updateDatabase(url);
  const house = await db
    .select({ id: players.id, versionId: versions.id })
    .from(players)
    .innerJoin(versions, eq(versions.playerId, players.id));
  const people: { id: string; versionId: string }[] = [];
  for (let index = 0; index < 6; index += 1) people.push(await addPlayer(db));
  const expected = new Map<string, MatchRecord>();
  const add = (id: string, outcome: Outcome) => {
    const record = expected.get(id) ?? { win: 0, draw: 0, loss: 0 };
    record[outcome] += 1;
    expected.set(id, record);
  };
  const other = { win: 'loss', draw: 'draw', loss: 'win' } as const;
  let random = 138;
  const next = (count: number) => (random = (random * 48_271) % 2_147_483_647) % count;
  const playAll = async (player: { id: string; versionId: string }) => {
    for (const opponent of [...people, ...house]) {
      if (opponent.id === player.id || next(3) === 0) continue;
      const results = Array.from(
        { length: 10 },
        () => (['win', 'draw', 'loss'] as const)[next(3)] ?? 'draw',
      );
      await addSeries(db, player, opponent, results);
      for (const outcome of results) {
        add(player.id, outcome);
        add(opponent.id, other[outcome]);
      }
    }
  };
  for (const player of people) await playAll(player);
  // The numbers go on with a second version, and a run that failed keeps what it finished.
  for (const { id } of people.slice(0, 2)) await playAll(await nextVersion(database, id));

  // A series that is under way isn't public, so nothing here may show it, also if all its matches
  // but one were played.
  const [player, opponent] = [people[2], people[3]];
  if (!player || !opponent) throw new Error('There are six.');
  const { versionId } = await nextVersion(database, player.id);
  await db.insert(rankingRuns).values({ versionId, status: 'ranking' });
  const [open] = await db
    .insert(series)
    .values({
      ...{ versionId, playerId: player.id, position: 1 },
      ...{ opponentId: opponent.id, opponentVersionId: opponent.versionId },
    })
    .returning();
  await db.insert(matches).values(
    Array.from({ length: 10 }, (_, index) => ({
      ...{ seriesId: open?.id ?? '', position: index + 1, seed: String(index).padStart(6, '0') },
      ...{ mapId: 'arena-1', engineVersion: '1.0.0', playerBot: 'A' as const },
      ...(index < 9 && {
        ...{ playedAt: new Date(), winner: 'A' as const, turns: 9 },
        ...{ reason: 'destroyed' as const, logHash: 'a'.repeat(64) },
      }),
    })),
  );

  const shown = await recordsOf(database);
  expect(shown.size).toBe(9);
  for (const [id, { seriesPlayed, winRate, record }] of shown) {
    const { win, draw, loss } = expected.get(id) ?? { win: 0, draw: 0, loss: 0 };
    const played = win + draw + loss;
    expect(record).toEqual({ win, draw, loss });
    expect(seriesPlayed * 10).toBe(played);
    expect(winRate).toBe(Math.floor((win / played) * 100 + 0.5));
  }
});
