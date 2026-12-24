// Ranks a version: chooses its opponents, plays the series and updates the ratings (ADR-007).
// "Ranking a version" in docs/architecture.md describes the whole of it.
import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import type { Database } from '../database/client.ts';
import { codeOf } from '../errorCode.ts';
import { finishSeries } from './finish.ts';
import { plan, randomSeed, readPlan } from './plan.ts';
import { playSeries } from './play.ts';
import { beat, claimRun, failRun, TakenOver } from './run.ts';
import type { Run } from './run.ts';

/** How long to wait before each new try of a step that failed, in milliseconds. */
const PAUSES = [250, 500, 1_000, 2_000, 4_000];
/** How old the last sign of life can get while matches are played, in milliseconds. */
const BEAT_EVERY = 5_000;
/** How long a worker goes on picking up other runs, in milliseconds. */
const HELP_FOR = 60_000;
/** Of the five connections of a copy of the API, those that ranking can use at once. */
const CONNECTIONS = 2;

export interface RankingOptions {
  wait?: (milliseconds: number) => Promise<unknown>;
  /** A clock for measuring, in milliseconds. */
  now?: () => number;
  createSeed?: () => string;
}

/**
 * Returns a function that ranks a version, if its run is waiting for that, and then any others that
 * were left behind. It never throws. Whatever stops it, the next call goes on from what is stored.
 */
export function createRanking(
  database: Pick<Database, 'db' | 'transaction'>,
  {
    wait = setTimeout,
    now = () => performance.now(),
    createSeed = randomSeed,
  }: RankingOptions = {},
): (versionId: string) => Promise<void> {
  const { db } = database;
  const limited = createLimit(CONNECTIONS);

  /** Does something with the database, and tries again if it fails. It must be safe to do twice. */
  async function step<T>(run: () => Promise<T>): Promise<T> {
    for (const pause of PAUSES) {
      try {
        return await limited(run);
      } catch (error) {
        if (error instanceof TakenOver) throw error;
        console.error(`Ranking: trying again (${codeOf(error)}).`);
      }
      await wait(pause);
    }
    return limited(run);
  }

  async function complete(run: Run): Promise<void> {
    let seen = now();
    const stayAlive = async () => {
      if (now() - seen < BEAT_EVERY) return;
      await step(() => beat(db, run));
      seen = now();
    };
    try {
      await step(() => plan(database, run, createSeed));
      const { total, open } = await step(() => readPlan(db, run));
      if (total === 0) throw new Error('There is nobody to play against');
      for (const series of open) {
        const played = await playSeries(series, stayAlive);
        await step(() => finishSeries(database, run, series, played));
        seen = now();
      }
    } catch (error) {
      if (error instanceof TakenOver) return;
      // If this doesn't work either, the run is picked up again later.
      await limited(() => failRun(db, run));
      // Never the error itself, which can have a script in it.
      console.error(`Ranking: version ${run.versionId} failed (${codeOf(error)}).`);
    }
  }

  /** Whether there was a run to pick up. */
  async function pickUp(versionId?: string): Promise<boolean> {
    const worker = randomUUID();
    const run = await step(() => claimRun(db, worker, versionId));
    if (run?.status === 'ranking') await complete({ versionId: run.versionId, worker });
    return run !== undefined;
  }

  return async (versionId) => {
    const start = now();
    try {
      await pickUp(versionId);
      while (now() - start < HELP_FOR && (await pickUp()));
    } catch (error) {
      console.error(`Ranking: stopped (${codeOf(error)}).`);
    }
  };
}

/** Lets so many run at once. The others wait for their turn. */
function createLimit(free: number) {
  const waiting: (() => void)[] = [];
  return async <T>(run: () => Promise<T>): Promise<T> => {
    if (free > 0) free -= 1;
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      return await run();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else free += 1;
    }
  };
}
