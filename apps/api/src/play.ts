// Plays a match, for ranking and for showing it again (ADR-006).
import { createHash } from 'node:crypto';
import { setImmediate } from 'node:timers/promises';
import { arena1 } from '@bot-arena/contracts';
import type { ArenaMap, BotId, EventLog, Program, Trace } from '@bot-arena/contracts';
import { ENGINE_VERSION, playMatch, serializeLog } from '@bot-arena/engine';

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

/**
 * Every released engine, by its version. One that ranked matches were played with stays here, next
 * to the one that replaces it (ADR-004). Maps are found by their ID in the same way.
 */
const engines = new Map([[ENGINE_VERSION, { playMatch, serializeLog }]]);
const maps = new Map<string, ArenaMap>([[arena1.id, arena1]]);

/** What new matches are played with. */
export const current = { engineVersion: ENGINE_VERSION, mapId: arena1.id };

/** Returns `undefined` for an engine or a map that isn't here. Throws if the engine refuses to play. */
export function play({ engineVersion, mapId, seed, scripts }: Setup): Played | undefined {
  const engine = engines.get(engineVersion);
  const map = maps.get(mapId);
  if (!engine || !map) return undefined;
  const { log, traces } = engine.playMatch({ map, seed, scripts });
  const text = engine.serializeLog(log);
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
