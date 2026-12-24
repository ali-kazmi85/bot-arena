import { MAX_VERSIONS_PER_DAY, versionSchema } from '@bot-arena/contracts';
import type { ApiError, SubmitRequest, Version } from '@bot-arena/contracts';
import { and, count, desc, eq, gte, sql } from 'drizzle-orm';
import type { Database } from '../database/client.ts';
import { players, rankingRuns, versions } from '../database/schema.ts';
import { isAbandoned } from '../ranking/run.ts';

const DAY = 24 * 60 * 60 * 1000;

/**
 * Stores the player's next version, makes it their active bot, and stores its ranking run, which
 * has the status `ranking` and no opponents yet. All of it happens, or nothing.
 *
 * The player's row stays locked meanwhile, so their submissions happen one after the other, on
 * whichever copies of the API they arrive. While a version is being ranked, the answer to another
 * is `ranking-in-progress` with its ID. So a second click, or a try after an answer that got lost,
 * leads to the version that is there and doesn't cost another of the day's submissions. If nobody is
 * working on that version's run any more, its ID is also in `abandoned`.
 */
export function submit(
  { transaction }: Pick<Database, 'transaction'>,
  playerId: string,
  { botName, script }: SubmitRequest,
): Promise<{ version: Version } | { refusal: ApiError; abandoned?: string | undefined }> {
  return transaction(async (tx) => {
    // Lets the player sign in somewhere else, which refers to this row, but not submit.
    await tx
      .select({ id: players.id })
      .from(players)
      .where(eq(players.id, playerId))
      .for('no key update');

    // A query of its own, because it has to see what was stored while the first one waited. The
    // same goes for the time. It's the database's, because copies of the API can disagree about
    // when midnight is. A `Date` drops what is smaller than a millisecond. Postgres would round it
    // up, perhaps to the next day.
    const [player] = await tx
      .select({
        name: players.name,
        now: sql`clock_timestamp()`.mapWith(versions.createdAt),
        latest: { id: versions.id, number: versions.number },
        status: rankingRuns.status,
        abandoned: isAbandoned,
      })
      .from(players)
      .leftJoin(versions, eq(versions.playerId, players.id))
      .leftJoin(rankingRuns, eq(rankingRuns.versionId, versions.id))
      .where(eq(players.id, playerId))
      .orderBy(desc(versions.number))
      .limit(1);
    if (!player) return { refusal: { error: 'signed-out' } };
    const { name, now, latest, status, abandoned } = player;
    if (name === null) return { refusal: { error: 'name-required' } };
    if (latest && status === 'ranking') {
      const refusal = { error: 'ranking-in-progress', versionId: latest.id } as const;
      return { refusal, abandoned: abandoned ? latest.id : undefined };
    }

    // In UTC, every day has the same length.
    const today = now.getTime() - (now.getTime() % DAY);
    const [submitted] = await tx
      .select({ today: count() })
      .from(versions)
      .where(and(eq(versions.playerId, playerId), gte(versions.createdAt, new Date(today))));
    if (submitted && submitted.today >= MAX_VERSIONS_PER_DAY) {
      const resetsAt = new Date(today + DAY).toISOString();
      return { refusal: { error: 'daily-limit', resetsAt } };
    }

    await tx
      .update(versions)
      .set({ active: false })
      .where(and(eq(versions.playerId, playerId), versions.active));
    const number = (latest?.number ?? 0) + 1;
    const [stored] = await tx
      .insert(versions)
      .values({ playerId, number, botName, script, active: true, createdAt: now })
      .returning({ id: versions.id });
    if (!stored) throw new Error('The version is not there');
    await tx.insert(rankingRuns).values({ versionId: stored.id, heartbeatAt: now });

    const version = versionSchema.parse({
      id: stored.id,
      number,
      botName,
      active: true,
      script,
      ranking: { status: 'ranking', matchesPlayed: 0, matchesTotal: null, series: [] },
    });
    return { version };
  });
}
