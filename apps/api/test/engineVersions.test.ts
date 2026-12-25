// What a release with a new engine finds: matches and runs that the version before it stored.
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { isWonByEnergy } from '@bot-arena/contracts';
import type { Program } from '@bot-arena/contracts';
import { ENGINE_VERSION } from '@bot-arena/engine';
import { builtInPrograms, parseScript } from '@bot-arena/script';
import { asc, eq, sql } from 'drizzle-orm';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { openDatabase } from '../src/database/client.ts';
import type { Database } from '../src/database/client.ts';
import { applyMigrations } from '../src/database/migrations.ts';
import { matches, series } from '../src/database/schema.ts';
import { listMatches } from '../src/matches/list.ts';
import { readMatch } from '../src/matches/read.ts';
import { readScripts, rerun } from '../src/matches/rerun.ts';
import { play } from '../src/play.ts';
import { finishSeries } from '../src/ranking/finish.ts';
import { plan, readPlan } from '../src/ranking/plan.ts';
import type { PlannedSeries, PlayedMatch } from '../src/ranking/play.ts';
import { claimRun } from '../src/ranking/run.ts';
import { readVersion } from '../src/versions/read.ts';
import { connect, postgres, withDatabase } from './database.ts';
import { abandon, addPlayer, audit, countedSeeds, enter, rankingOf } from './rankingTest.ts';

type Tables = Pick<Database, 'db' | 'transaction'>;

const OLD = '1.0.0';
const MIGRATIONS = resolve(import.meta.dirname, '../migrations');

/** Fetches energy before it fights, so it often has more than the other bot on equal health. */
const collector = ((): Program => {
  const { program } = parseScript(`loop {
    loop 4 {
      if scan is enemy { shoot } else if scan is energy { move } else { turn right }
    }
    if scan is enemy { shoot } else if scan is wall { turn left } else { move }
  }`);
  if (!program) throw new Error('The script has errors.');
  return program;
})();

const folders: string[] = [];
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

/** The migrations of the release before this one, which had no wins by energy. */
function migrationsBefore(): string {
  const folder = mkdtempSync(join(tmpdir(), 'bot-arena-migrations-'));
  folders.push(folder);
  cpSync(MIGRATIONS, folder, { recursive: true });
  const path = join(folder, 'meta/_journal.json');
  const journal = JSON.parse(readFileSync(path, 'utf8')) as { entries: { tag: string }[] };
  const entries = journal.entries.filter(({ tag }) => tag < '0005');
  expect(entries).toHaveLength(5);
  writeFileSync(path, JSON.stringify({ ...journal, entries }));
  return folder;
}

/** What the release before stored for a series. */
const playedBefore = ({ script, opponentScript, matches }: PlannedSeries): PlayedMatch[] =>
  matches.map(({ id, seed, playerBot }) => {
    const [A, B] = playerBot === 'A' ? [script, opponentScript] : [opponentScript, script];
    const setup = { engineVersion: OLD, mapId: 'arena-1' };
    const match = play({ ...setup, seed, scripts: { A, B } });
    if (!match) throw new Error('There is no such engine.');
    return { id, playerBot, ...setup, ...match.log.result, logHash: match.hash };
  });

/** A run that the release before started. It finished `count` series and then stopped. */
async function startBefore(database: Tables, count: number) {
  const { db } = database;
  for (const script of Object.values(builtInPrograms)) await addPlayer(db, { script });
  const me = await addPlayer(db, { script: collector });
  const versionId = await enter(database, me.id, collector);
  const run = { versionId, worker: '90000000-0000-4000-8000-000000000001' };
  expect(await claimRun(db, run.worker, versionId)).toBeDefined();
  await plan(database, run, countedSeeds());
  await db.update(matches).set({ engineVersion: OLD });
  const { open } = await readPlan(db, run);
  expect(open).toHaveLength(3);
  for (const one of open.slice(0, count)) await finishSeries(database, run, one, playedBefore(one));
  return { playerId: me.id, versionId };
}

const rowsOf = async (db: Database['db']) =>
  (await db.execute(sql`select * from matches order by id`)).rows;

/** The engines of each series' matches, in the order of the series. */
async function enginesOf(db: Database['db']) {
  const rows = await db
    .select({ position: series.position, engine: matches.engineVersion })
    .from(matches)
    .innerJoin(series, eq(series.id, matches.seriesId))
    .orderBy(asc(series.position));
  return [...Map.groupBy(rows, ({ position }) => position).values()].map((group) => [
    ...new Set(group.map(({ engine }) => engine)),
  ]);
}

const replay = async (db: Database['db'], id: string) => {
  const match = await readMatch(db, id);
  if (!match) throw new Error('The match is not there.');
  return { match, played: rerun(match, await readScripts(db, match)) };
};

it.skipIf(postgres === undefined)(
  'a run from before the release goes on after it, and old matches keep their results',
  async () => {
    await withDatabase(async (url) => {
      await applyMigrations(url, { folder: migrationsBefore() });
      const { close, ...database } = openDatabase(url);
      const { db } = database;
      try {
        const { playerId, versionId } = await startBefore(database, 1);
        const before = await rowsOf(db);

        await applyMigrations(url);
        expect(await rowsOf(db)).toEqual(before);

        // The version before is still running, and can go on with the new tables.
        const claimed = { versionId, worker: '90000000-0000-4000-8000-000000000001' };
        const [second] = (await readPlan(db, claimed)).open;
        if (!second) throw new Error('There is no second series.');
        await finishSeries(database, claimed, second, playedBefore(second));

        // Its process ends, and this version takes the run over.
        await abandon(db);
        await rankingOf(database)(versionId);
        const result = await readVersion(db, playerId, versionId);
        const ranking = result?.version.ranking;
        expect(ranking).toMatchObject({ status: 'ranked', matchesPlayed: 30 });
        expect(await enginesOf(db)).toEqual([[OLD], [OLD], [ENGINE_VERSION]]);
        await audit(db);

        // Every match is still what it was, and what both lists say about it is in its own log.
        const { matches: listed } = await listMatches(db, playerId);
        expect(listed).toHaveLength(20);
        const inSeries = ranking?.series.flatMap((one) => one.matches) ?? [];
        const seen = { [OLD]: 0, [ENGINE_VERSION]: 0 };
        for (const { id, byEnergy } of inSeries) {
          const { match, played } = await replay(db, id);
          expect(played?.hash).toBe(match.logHash);
          expect(played?.log.engineVersion).toBe(match.engineVersion);
          const isByEnergy = isWonByEnergy(match.reason ?? 'destroyed');
          expect(byEnergy).toBe(isByEnergy ? true : undefined);
          if (isByEnergy) seen[ENGINE_VERSION] += 1;
          const inList = listed.find((one) => one.id === id);
          if (inList) expect(inList.reason).toBe(match.reason);
          // A draw that energy would break now.
          const now = play({
            ...match,
            engineVersion: ENGINE_VERSION,
            scripts: await readScripts(db, match),
          });
          if (match.engineVersion === OLD && isWonByEnergy(now?.log.result.reason ?? 'destroyed')) {
            expect(match.winner).toBeNull();
            seen[OLD] += 1;
          }
        }
        expect(Math.min(...Object.values(seen))).toBeGreaterThan(0);
      } finally {
        await close();
      }
    });
  },
);

it.skipIf(postgres === undefined)('only the new tables take a win by energy', async () => {
  await withDatabase(async (url) => {
    await applyMigrations(url, { folder: migrationsBefore() });
    const { close, ...database } = openDatabase(url);
    await startBefore(database, 0);
    await close();
    const client = await connect(url);
    const store = (reason: string) =>
      client
        .query(
          `update matches set played_at = now(), winner = 'A', reason = $1, turns = 9,
             log_hash = repeat('a', 64)
           where id = (select id from matches where played_at is null limit 1)`,
          [reason],
        )
        .then(
          () => 'stored',
          (error: unknown) => (error as { constraint?: string }).constraint,
        );
    try {
      const reasons = [
        'destroyed',
        'turn-limit',
        'destroyed-energy',
        'turn-limit-energy',
        'energy',
      ];
      const all = async () => {
        const results = [];
        for (const reason of reasons) results.push(await store(reason));
        return results;
      };
      const refused = 'matches_reason_valid';
      expect(await all()).toEqual(['stored', 'stored', refused, refused, refused]);
      await applyMigrations(url);
      expect(await all()).toEqual(['stored', 'stored', 'stored', 'stored', refused]);
    } finally {
      await client.end();
    }
  });
});
