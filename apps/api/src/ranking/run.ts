import { and, eq, inArray, isNull, lt, notInArray, or, sql } from 'drizzle-orm';
import type { Database } from '../database/client.ts';
import { rankingRuns } from '../database/schema.ts';

type Db = Database['db'];

/** A run, and the worker that has it. */
export interface Run {
  versionId: string;
  /** A random ID, new each time that a run is picked up. */
  worker: string;
}

/** Another worker has the run now, or it has ended. */
export class TakenOver extends Error {}

/** How long a run can go without a sign of life before another worker takes it, in seconds. */
const STALE_AFTER = 20;
/**
 * How often a run can be picked up without finishing a series. One that ends its process each time
 * has to fail at some point, because its player can't submit until it ends.
 */
export const MAX_ATTEMPTS = 5;

// The database's clock, because those of several copies of the API can disagree.
const now = sql`clock_timestamp()`;
const isStale = lt(rankingRuns.heartbeatAt, sql`${now} - make_interval(secs => ${STALE_AFTER})`);
const isRanking = eq(rankingRuns.status, 'ranking');
/** Whether a run should go on, but its worker gave no sign of life for too long. */
export const isAbandoned = sql<boolean>`${and(isRanking, isStale)}`;

/**
 * Takes a run that nobody is working on: the one of `versionId`, or else the one that has waited
 * longest, but none of `except`. One that was picked up too often fails instead. Only one worker can
 * get a run. After a lost answer, asking again with a `versionId` gives the same worker the same
 * run. Without one it can give another, and the first is abandoned until someone takes it.
 */
export async function claimRun(
  db: Db,
  worker: string,
  versionId?: string,
  except: readonly string[] = [],
) {
  const isMine = eq(rankingRuns.worker, worker);
  const oldest = db
    .select({ id: rankingRuns.versionId })
    .from(rankingRuns)
    .where(and(isRanking, isStale, notInArray(rankingRuns.versionId, [...except])))
    .orderBy(rankingRuns.heartbeatAt)
    .limit(1)
    .for('update', { skipLocked: true });
  const isChosen =
    versionId === undefined
      ? eq(rankingRuns.versionId, sql`(${oldest})`)
      : and(eq(rankingRuns.versionId, versionId), or(isNull(rankingRuns.worker), isStale, isMine));
  const isNew = sql`${rankingRuns.worker} is distinct from ${worker}::uuid`;
  const [run] = await db
    .update(rankingRuns)
    .set({
      worker,
      heartbeatAt: now,
      attempts: sql`${rankingRuns.attempts} + (${isNew})::int`,
      status: sql`case when ${isNew} and ${rankingRuns.attempts} >= ${MAX_ATTEMPTS}
        then 'failed' else 'ranking' end`,
    })
    .where(and(isRanking, isChosen))
    .returning({ versionId: rankingRuns.versionId, status: rankingRuns.status });
  return run;
}

const isOf = ({ versionId, worker }: Run) =>
  and(eq(rankingRuns.versionId, versionId), eq(rankingRuns.worker, worker), isRanking);

/**
 * Shows that the runs of these workers are alive. It never waits for a lock: a run that is locked is
 * just being changed, and shows it that way.
 */
export async function beat(db: Db, workers: readonly string[]): Promise<void> {
  const runs = db
    .select({ id: rankingRuns.versionId })
    .from(rankingRuns)
    .where(and(isRanking, inArray(rankingRuns.worker, [...workers])))
    .for('no key update', { skipLocked: true });
  await db
    .update(rankingRuns)
    .set({ heartbeatAt: now })
    .where(inArray(rankingRuns.versionId, runs));
}

/** Ends the run as failed. The series that it finished stay, and a retry goes on from there. */
export async function failRun(db: Db, run: Run): Promise<void> {
  await db.update(rankingRuns).set({ status: 'failed' }).where(isOf(run));
}

/** Keeps the run as it is until the transaction ends. Throws `TakenOver` if it isn't this worker's. */
export async function lockRun(tx: Db, run: Run): Promise<void> {
  const rows = await tx
    .select({ versionId: rankingRuns.versionId })
    .from(rankingRuns)
    .where(isOf(run))
    .for('update');
  if (rows.length === 0) throw new TakenOver();
}

/**
 * Ends a query of this transaction in the database itself before we would give up on it, and sooner
 * if it only waits for a lock. So a query that we don't wait for any more can't keep its locks.
 */
export async function limitWaits(tx: Db): Promise<void> {
  await tx.execute(
    sql`select set_config('lock_timeout', '3s', true), set_config('statement_timeout', '8s', true)`,
  );
}
