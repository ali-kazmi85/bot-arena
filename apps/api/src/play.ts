// Plays a match, for ranking and for showing it again (ADR-006).
import { createHash } from 'node:crypto';
import { setImmediate } from 'node:timers/promises';
import { arena1 } from '@bot-arena/contracts';
import type { ArenaMap, BotId, EventLog, Program, Trace } from '@bot-arena/contracts';
import { ENGINE_VERSION, isEngineVersion, playMatch, serializeLog } from '@bot-arena/engine';

/** What a match is played from. */
export interface Setup {
  engineVersion: string;
  mapId: string;
  seed: string;
  scripts: Record<BotId, Program>;
}

export interface Played {
  log: EventLog;
  /** The log's canonical text. */
  text: string;
  /** The SHA-256 of `text`. */
  hash: string;
  /** Each one is private to that bot's owner. */
  traces: Record<BotId, Trace>;
}

/** Every map that matches were played on, by its ID. */
const maps = new Map<string, ArenaMap>([[arena1.id, arena1]]);

/** What new matches are played with. */
export const current = { engineVersion: ENGINE_VERSION, mapId: arena1.id };

/**
 * Plays with the engine that has this version. It has every one that was released (ADR-004). Returns
 * `undefined` for an engine or a map that isn't here. Throws if the engine refuses to play.
 */
export function play({ engineVersion, mapId, seed, scripts }: Setup): Played | undefined {
  const map = maps.get(mapId);
  if (!isEngineVersion(engineVersion) || !map) return undefined;
  const { log, traces } = playMatch({ map, seed, scripts }, engineVersion);
  const text = serializeLog(log);
  return { log, text, hash: createHash('sha256').update(text).digest('hex'), traces };
}

let last: Promise<unknown> = Promise.resolve();

/**
 * Waits for a turn to play one match. A match can't be interrupted, so between any two, whoever
 * they're for, this process answers the requests that came in. Everyone who waits here takes turns.
 */
export function nextTurn(): Promise<unknown> {
  last = last.then(() => setImmediate());
  return last;
}
