import type { BotId } from '@bot-arena/contracts';
import type { Database } from '../database/client.ts';
import { nextTurn } from '../play.ts';
import { createLimit } from '../ranking/limit.ts';
import type { StoredMatch } from './read.ts';
import { readScripts, rerun } from './rerun.ts';
import { createTextCache } from './textCache.ts';

/** How many characters of logs a copy of the API keeps, one byte each: some 300 of the longest. */
const MAX_KEPT = 20_000_000;
/** How many different matches can be waiting to be played again. */
export const MAX_WAITING = 300;

type Refusal = { error: 'replay-mismatch' | 'rate-limited' };
/** As JSON. */
type Run = Record<'script' | 'trace', string>;

type Replay =
  (Refusal & { log?: never }) | { error?: never; log: string; runs: Record<BotId, () => Run> };

export interface Replays {
  /** The match's log as JSON. It's public. */
  logOf: (match: StoredMatch) => Promise<{ log: string } | Refusal>;
  /** What one bot did, for whoever may know it. Check that first. */
  runOf: (match: StoredMatch, bot: BotId) => Promise<Run | Refusal>;
}

/**
 * Plays stored matches again and compares them with what was stored (ADR-006): one at a time and
 * taking turns with ranking. So however many are asked for, ranking gets at least every other turn,
 * and requests are answered in between. Everyone who asks for a match that is already on its way
 * waits for the same one.
 *
 * Only logs are kept for later, never a script or a trace.
 */
export function createReplays(db: Database['db']): Replays {
  const logs = createTextCache(MAX_KEPT);
  const underWay = new Map<string, Promise<Replay>>();
  const oneAtATime = createLimit(1).first;

  async function replay(match: StoredMatch, key: string): Promise<Replay> {
    // Before waiting for a turn, so that a slow database doesn't make everyone wait in line.
    const scripts = await readScripts(db, match);
    const played = await oneAtATime(async () => {
      await nextTurn();
      return rerun(match, scripts);
    });
    if (!played) return { error: 'replay-mismatch' };
    logs.set(key, played.text);
    const { traces } = played;
    const runs = { A: once(() => run('A')), B: once(() => run('B')) };
    const run = (bot: BotId): Run => ({
      script: JSON.stringify(scripts[bot]),
      trace: JSON.stringify(traces[bot]),
    });
    return { log: played.text, runs };
  }

  async function join(match: StoredMatch, key: string): Promise<Replay> {
    let going = underWay.get(key);
    if (!going) {
      if (underWay.size >= MAX_WAITING) return { error: 'rate-limited' };
      going = replay(match, key).finally(() => underWay.delete(key));
      underWay.set(key, going);
    }
    return going;
  }

  return {
    logOf: async (match) => {
      const key = keyOf(match);
      const kept = logs.get(key);
      if (kept !== undefined) return { log: kept };
      const result = await join(match, key);
      return result.error ? { error: result.error } : { log: result.log };
    },
    runOf: async (match, bot) => {
      const result = await join(match, keyOf(match));
      return result.error ? { error: result.error } : result.runs[bot]();
    },
  };
}

/** Everything that is stored of a match, so that a kept log is never used for a row that differs. */
const keyOf = ({ playedAt, sides, ...match }: StoredMatch) =>
  JSON.stringify([match, playedAt, sides.A.versionId, sides.B.versionId]);

/** Makes something when it's first asked for, however often that is. */
function once<T>(make: () => T): () => T {
  let made: { value: T } | undefined;
  return () => (made ??= { value: make() }).value;
}
