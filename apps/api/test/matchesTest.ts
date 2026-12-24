import type { BotId, Outcome } from '@bot-arena/contracts';
import { eq, sql } from 'drizzle-orm';
import type { Database } from '../src/database/client.ts';
import { matches, series } from '../src/database/schema.ts';
import type { World } from './signInTest.ts';

type Db = Database['db'];

/** Everything of an answer that someone could compare. */
export const all = async (response: Response) => ({
  status: response.status,
  headers: [...response.headers],
  body: await response.text(),
});

/** Does what the API left for after its responses, such as ranking what was submitted. */
export async function work(world: World): Promise<void> {
  while (world.work.length > 0) await world.work.shift()?.();
}

interface Entrant {
  id: string;
  versionId: string;
}

/**
 * Stores a finished series, as `player` saw it, without playing it: its log hashes are made up. The
 * version must not have a series against this opponent yet. Returns the IDs of its matches.
 */
export async function addSeries(
  db: Db,
  player: Entrant,
  opponent: Entrant,
  outcomes: readonly Outcome[],
  finishedAt = new Date(),
): Promise<string[]> {
  await db.execute(sql`insert into ranking_runs (version_id, status)
    values (${player.versionId}, 'failed') on conflict do nothing`);
  const position = (await db.$count(series, eq(series.versionId, player.versionId))) + 1;
  const [added] = await db
    .insert(series)
    .values({
      ...{ versionId: player.versionId, playerId: player.id, position },
      ...{ opponentId: opponent.id, opponentVersionId: opponent.versionId },
      ...{ finishedAt, opponentRating: 1200, ratingChange: 0 },
    })
    .returning({ id: series.id });
  if (!added) throw new Error('The series is not there.');
  const rows = outcomes.map((outcome, index) => {
    const playerBot: BotId = index % 2 === 0 ? 'A' : 'B';
    const other: BotId = index % 2 === 0 ? 'B' : 'A';
    return {
      ...{ seriesId: added.id, position: index + 1, seed: String(index).padStart(6, '0') },
      ...{ mapId: 'arena-1', engineVersion: '1.0.0', playerBot, playedAt: finishedAt, turns: 9 },
      ...{ reason: 'destroyed' as const, logHash: 'a'.repeat(64) },
      winner: outcome === 'draw' ? null : outcome === 'win' ? playerBot : other,
    };
  });
  // Backwards, so that nothing depends on the order in the table.
  const stored = await db.insert(matches).values(rows.reverse()).returning({ id: matches.id });
  return stored.map(({ id }) => id).reverse();
}

/** `count` outcomes: so many wins, then so many draws, then losses. */
export const outcomes = (wins: number, draws = 0, count = 10): Outcome[] =>
  Array.from({ length: count }, (_, index) =>
    index < wins ? 'win' : index < wins + draws ? 'draw' : 'loss',
  );

/** Changes stored rows that the database protects, as someone with full access to it could. */
export async function tamper(db: Db, table: 'matches' | 'versions', change: string) {
  await db.execute(sql.raw(`alter table ${table} disable trigger user`));
  await db.execute(sql.raw(`update ${table} set ${change}`));
  await db.execute(sql.raw(`alter table ${table} enable trigger user`));
}
