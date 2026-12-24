import type { ApiError } from '@bot-arena/contracts';
import { and, eq, sql } from 'drizzle-orm';
import type { Database } from '../database/client.ts';
import { players, rankingRuns, versions } from '../database/schema.ts';

/**
 * Sets the failed run of the player's active version back to `ranking`, with the opponents, seeds
 * and finished series that it has. Returns why not, if it can't. The player's row is locked as for
 * a submission, so that the version can't stop being the active one meanwhile.
 */
export function retry(
  { transaction }: Pick<Database, 'transaction'>,
  playerId: string,
  versionId: string,
): Promise<ApiError | undefined> {
  return transaction(async (tx) => {
    await tx
      .select({ id: players.id })
      .from(players)
      .where(eq(players.id, playerId))
      .for('no key update');
    const [version] = await tx
      .select({ active: versions.active })
      .from(versions)
      .where(and(eq(versions.id, versionId), eq(versions.playerId, playerId)));
    if (!version) return { error: 'not-found' };
    if (!version.active) return { error: 'not-retryable' };
    const { rowCount } = await tx
      .update(rankingRuns)
      .set({ status: 'ranking', worker: null, attempts: 0, heartbeatAt: sql`clock_timestamp()` })
      .where(and(eq(rankingRuns.versionId, versionId), eq(rankingRuns.status, 'failed')));
    return rowCount === 0 ? { error: 'not-retryable' } : undefined;
  });
}
