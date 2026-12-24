import { isDeepStrictEqual } from 'node:util';
import { builtInBots, builtInPrograms } from '@bot-arena/script';
import { and, desc, eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { players, versions } from './schema.ts';

/**
 * Makes the built-in bots players, each with its script as the active version (ADR-009). Where they
 * are there already, it changes nothing. A bot whose script is another than the active version's
 * gets a new version and keeps its rating and its old versions, since matches refer to them.
 */
export function storeBuiltInBots(db: NodePgDatabase): Promise<void> {
  return db.transaction(async (tx) => {
    for (const { id, name } of builtInBots) {
      await tx.insert(players).values({ name, builtIn: true }).onConflictDoNothing();
      // Locked, so that two runs of this can't both add a version.
      const [player] = await tx
        .select({ id: players.id })
        .from(players)
        .where(and(eq(players.name, name), players.builtIn))
        .for('no key update');
      if (!player) throw new Error(`The built-in bot ${id} is not there`);
      const playerId = player.id;
      const [latest] = await tx
        .select({ number: versions.number, script: versions.script })
        .from(versions)
        .where(eq(versions.playerId, playerId))
        .orderBy(desc(versions.number))
        .limit(1);
      const script = builtInPrograms[id];
      if (latest && isDeepStrictEqual(latest.script, script)) continue;
      await tx.update(versions).set({ active: false }).where(eq(versions.playerId, playerId));
      const number = (latest?.number ?? 0) + 1;
      await tx.insert(versions).values({ playerId, number, botName: name, script, active: true });
    }
  });
}
