// Ranks a version: chooses its opponents, plays the series and updates the ratings (ADR-007).
// "Ranking a version" in docs/architecture.md describes the whole of it.
import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import type { Database } from '../database/client.ts';
import { codeOf } from '../errorCode.ts';
import { finishSeries } from './finish.ts';
import { createLimit } from './limit.ts';
import { plan, randomSeed, readPlan } from './plan.ts';
import { playSeries } from './play.ts';
import { beat, claimRun, failRun, TakenOver } from './run.ts';
import type { Run } from './run.ts';

/** How long to wait before each new try of a step that failed, in milliseconds. */
const PAUSES = [250, 500, 1_000, 2_000, 4_000];
/** How often a process shows that its runs are alive, in milliseconds. */
const BEAT_EVERY = 5_000;
/** How long a worker goes on picking up other runs, in milliseconds. */
const HELP_FOR = 60_000;
/** Of the five connections of a copy of the API, those that steps of ranking can use at once. */
const CONNECTIONS = 2;

export interface RankingOptions {
  wait?: (milliseconds: number) => Promise<unknown>;
  /** A clock for measuring, in milliseconds. */
  now?: () => number;
  beatEvery?: number;
  createSeed?: () => string;
}

/** Neither ever throws. Whatever stops them, the next call goes on from what is stored. */
export interface Ranking {
  /** Ranks a version whose run was just stored, and then runs of anyone that were left behind. */
  start: (versionId: string) => Promise<void>;
  /**
   * The same for a run that looks abandoned. However often it's called, only one call for a version
   * does anything at a time, and none while this process is working on it.
   */
  resume: (versionId: string) => Promise<void>;
}

export function createRanking(
  database: Pick<Database, 'db' | 'transaction'>,
  {
    wait = setTimeout,
    now = () => performance.now(),
    beatEvery = BEAT_EVERY,
    createSeed = randomSeed,
  }: RankingOptions = {},
): Ranking {
  const { db } = database;
  const limit = createLimit(CONNECTIONS);
  /** The runs that this process is working on: the version of each worker. */
  const working = new Map<string, string>();
  const resuming = new Set<string>();
  let helping = false;

  /** Does something with the database, and tries again if it fails. It must be safe to do twice. */
  async function step<T>(run: () => Promise<T>, take = limit.first): Promise<T> {
    for (const pause of PAUSES) {
      try {
        return await take(run);
      } catch (error) {
        if (error instanceof TakenOver) throw error;
        console.error(`Ranking: trying again (${codeOf(error)}).`);
      }
      await wait(pause);
    }
    return take(run);
  }

  // One query for all runs of this process, which waits for none of their steps. So however long
  // those take, a run looks abandoned only if its process is gone, stands still or has no database.
  let timer: NodeJS.Timeout | undefined;
  let beating = false;
  async function showLife(): Promise<void> {
    if (beating) return;
    beating = true;
    try {
      await beat(db, [...working.keys()]);
    } catch (error) {
      console.error(`Ranking: no sign of life (${codeOf(error)}).`);
    } finally {
      beating = false;
    }
  }

  async function complete(run: Run): Promise<void> {
    working.set(run.worker, run.versionId);
    timer ??= setInterval(() => void showLife(), beatEvery);
    try {
      await step(() => plan(database, run, createSeed));
      const { total, open } = await step(() => readPlan(db, run));
      if (total === 0) throw new Error('There is nobody to play against');
      for (const series of open) {
        const played = await playSeries(series);
        await step(() => finishSeries(database, run, series, played));
      }
    } catch (error) {
      if (error instanceof TakenOver) return;
      // If this doesn't work either, the run is picked up again later.
      await limit.first(() => failRun(db, run));
      // Never the error itself, which can have a script in it.
      console.error(`Ranking: version ${run.versionId} failed (${codeOf(error)}).`);
    } finally {
      working.delete(run.worker);
      if (working.size === 0) {
        clearInterval(timer);
        timer = undefined;
      }
    }
  }

  /** Whether there was a run to pick up. */
  async function pickUp(versionId?: string): Promise<boolean> {
    const worker = randomUUID();
    const claim = () => claimRun(db, worker, versionId, [...working.values()]);
    const run = await step(claim, limit.later);
    if (run?.status === 'ranking') await complete({ versionId: run.versionId, worker });
    return run !== undefined;
  }

  /** Goes on with other runs that were left behind. One worker of a process does that at a time. */
  async function help(): Promise<void> {
    if (helping) return;
    helping = true;
    try {
      const start = now();
      while (now() - start < HELP_FOR && (await pickUp()));
    } finally {
      helping = false;
    }
  }

  async function start(versionId: string): Promise<void> {
    try {
      await pickUp(versionId);
      await help();
    } catch (error) {
      console.error(`Ranking: stopped (${codeOf(error)}).`);
    }
  }

  return {
    start,
    resume: async (versionId) => {
      if (resuming.has(versionId) || [...working.values()].includes(versionId)) return;
      resuming.add(versionId);
      try {
        await start(versionId);
      } finally {
        resuming.delete(versionId);
      }
    },
  };
}
