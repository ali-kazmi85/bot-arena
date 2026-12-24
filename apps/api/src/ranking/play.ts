import type { BotId, EndReason, Program } from '@bot-arena/contracts';
import { current, nextTurn, play } from '../play.ts';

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

/** Plays a series' matches, in their order. */
export async function playSeries({
  script,
  opponentScript,
  matches,
}: PlannedSeries): Promise<PlayedMatch[]> {
  const played: PlayedMatch[] = [];
  for (const { id, seed, playerBot } of matches) {
    await nextTurn();
    const scripts =
      playerBot === 'A' ? { A: script, B: opponentScript } : { A: opponentScript, B: script };
    const match = play({ ...current, seed, scripts });
    if (!match) throw new Error('This engine or map is not here');
    played.push({ id, playerBot, ...match.log.result, ...current, logHash: match.hash });
  }
  return played;
}

export const pointsOf = (matches: readonly PlayedMatch[]): number =>
  matches.reduce(
    (sum, { winner, playerBot }) => sum + (winner === null ? 0.5 : winner === playerBot ? 1 : 0),
    0,
  );
