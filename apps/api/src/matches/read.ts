import type { BotId, Player } from '@bot-arena/contracts';
import { aliasedTable, and, eq } from 'drizzle-orm';
import type { Database } from '../database/client.ts';
import { matches, players, series, versions } from '../database/schema.ts';
import { finished } from './finished.ts';

type Db = Database['db'];

/** Everything that is stored of a public match, apart from the scripts. */
export type StoredMatch = NonNullable<Awaited<ReturnType<typeof readMatch>>>;

/**
 * A match that anyone can watch, whoever asks. One of a series that isn't finished is the same query
 * and the same answer as one that doesn't exist.
 */
export async function readMatch(db: Db, id: string) {
  const opponents = aliasedTable(players, 'opponents');
  const nameOf = ({ id, name, builtIn }: Pick<typeof players, 'id' | 'name' | 'builtIn'>) => ({
    ...{ id, name, builtIn },
  });
  const [row] = await db
    .select({
      match: {
        id: matches.id,
        engineVersion: matches.engineVersion,
        mapId: matches.mapId,
        seed: matches.seed,
        winner: matches.winner,
        reason: matches.reason,
        turns: matches.turns,
        logHash: matches.logHash,
      },
      playedAt: matches.playedAt,
      playerBot: matches.playerBot,
      player: nameOf(players),
      versionId: series.versionId,
      opponent: nameOf(opponents),
      opponentVersionId: series.opponentVersionId,
    })
    .from(matches)
    .innerJoin(series, eq(series.id, matches.seriesId))
    .innerJoin(players, eq(players.id, series.playerId))
    .innerJoin(opponents, eq(opponents.id, series.opponentId))
    .where(and(eq(matches.id, id), finished));
  if (!row) return undefined;
  const { match, playedAt, playerBot, player, versionId, opponent, opponentVersionId } = row;
  const side = { player: player as Player, versionId };
  const other = { player: opponent as Player, versionId: opponentVersionId };
  const sides: Record<BotId, typeof side> =
    playerBot === 'A' ? { A: side, B: other } : { A: other, B: side };
  return { ...match, playedAt, sides };
}

/** The name and number of a version, only for the player it belongs to. */
export async function readOwnVersion(db: Db, playerId: string, id: string) {
  const [version] = await db
    .select({ id: versions.id, number: versions.number, botName: versions.botName })
    .from(versions)
    .where(and(eq(versions.id, id), eq(versions.playerId, playerId)));
  return version;
}
