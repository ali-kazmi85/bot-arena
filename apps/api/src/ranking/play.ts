import { createHash } from 'node:crypto';
import { setImmediate } from 'node:timers/promises';
import { arena1 } from '@bot-arena/contracts';
import type { BotId, EndReason, Program } from '@bot-arena/contracts';
import { playMatch, serializeLog } from '@bot-arena/engine';

/** A series that has to be played, with everything the matches need. */
export interface PlannedSeries {
  id: string;
  playerId: string;
  opponentId: string;
  script: Program;
  opponentScript: Program;
  matches: { id: string; seed: string; playerBot: BotId }[];
}

export interface PlayedMatch {
  id: string;
  playerBot: BotId;
  mapId: string;
  engineVersion: string;
  winner: BotId | null;
  reason: EndReason;
  turns: number;
  logHash: string;
}

let last: Promise<unknown> = Promise.resolve();

/**
 * Waits for a turn to play one match. A match can't be interrupted, so between any two, whichever
 * runs they belong to, this process answers the requests that came in. Runs take turns.
 */
function nextTurn(): Promise<unknown> {
  last = last.then(() => setImmediate());
  return last;
}

/** Plays a series' matches, in their order. `beforeEach` can end it early by throwing. */
export async function playSeries(
  { script, opponentScript, matches }: PlannedSeries,
  beforeEach: () => Promise<void>,
): Promise<PlayedMatch[]> {
  const played: PlayedMatch[] = [];
  for (const { id, seed, playerBot } of matches) {
    await beforeEach();
    await nextTurn();
    const scripts =
      playerBot === 'A' ? { A: script, B: opponentScript } : { A: opponentScript, B: script };
    const { log } = playMatch({ map: arena1, seed, scripts });
    played.push({
      ...{ id, playerBot, ...log.result },
      ...{ mapId: log.mapId, engineVersion: log.engineVersion },
      logHash: createHash('sha256').update(serializeLog(log)).digest('hex'),
    });
  }
  return played;
}

export const pointsOf = (matches: readonly PlayedMatch[]): number =>
  matches.reduce(
    (sum, { winner, playerBot }) => sum + (winner === null ? 0.5 : winner === playerBot ? 1 : 0),
    0,
  );
