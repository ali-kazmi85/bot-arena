import { builtInPrograms } from '@bot-arena/script';
import { asc, eq, sql } from 'drizzle-orm';
import { expect } from 'vitest';
import type { Database } from '../src/database/client.ts';
import { updateDatabase } from '../src/database/migrations.ts';
import { players, versions } from '../src/database/schema.ts';
import { databaseTest as it } from './databaseTest.ts';

const read = (db: Database['db']) =>
  db
    .select({ player: players, version: versions })
    .from(players)
    .innerJoin(versions, eq(versions.playerId, players.id))
    .orderBy(asc(players.name), asc(versions.number));

it('are players with their public scripts, however often they are stored', async ({
  database: { db, url },
}) => {
  await Promise.all(Array.from({ length: 5 }, () => updateDatabase(url)));
  const stored = await read(db);
  expect(stored.map(({ player, version }) => [player.name, version.script])).toEqual([
    ['Charger', builtInPrograms.charger],
    ['Hunter', builtInPrograms.hunter],
    ['Sentry', builtInPrograms.sentry],
  ]);
  for (const { player, version } of stored) {
    // Without a Google ID, there is nothing to sign in to them with.
    expect(player).toMatchObject({ builtIn: true, rating: 1200, googleSubject: null });
    expect(version).toMatchObject({ number: 1, active: true, botName: player.name });
  }
  await updateDatabase(url);
  expect(await read(db)).toEqual(stored);
});

it('get another version when their script changes, and keep their rating', async ({
  database: { db, url },
}) => {
  await updateDatabase(url);
  // As an earlier release would have left it.
  await db.execute(sql`alter table versions disable trigger versions_keep`);
  await db.execute(sql`update versions set script = '{"astVersion":1,"body":[]}'
    where bot_name = 'Sentry'`);
  await db.execute(sql`alter table versions enable trigger versions_keep`);
  await db.update(players).set({ rating: 1234.5 }).where(eq(players.name, 'Sentry'));
  const before = await read(db);

  await updateDatabase(url);
  const after = await read(db);
  expect(after.slice(0, 2)).toEqual(before.slice(0, 2));
  const [, , old] = before;
  expect(after.slice(2)).toMatchObject([
    { version: { ...old?.version, active: false } },
    {
      player: { rating: 1234.5 },
      version: { number: 2, active: true, script: builtInPrograms.sentry },
    },
  ]);
});
