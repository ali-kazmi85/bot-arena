import {
  arena1,
  botNameSchema,
  engineVersionSchema,
  seedSchema,
  type EventLog,
  type Outcome,
} from '@bot-arena/contracts';
import {
  ENGINE_VERSION,
  isEngineVersion,
  playMatch,
  serializeLog,
  type EngineVersion,
  type MatchOutput,
} from '@bot-arena/engine';
import { findBuiltInBot } from '@bot-arena/script/bots';
import { findRival } from '@bot-arena/script/rivals';
import { z } from 'zod';
import type { Cast } from '../replay/cast.ts';
import { matchScriptSchema } from '../replay/matchScript.ts';
import { programToRun, type Script } from '../scripts/content.ts';
import { opponentName, opponentProgram, opponentSchema } from './opponents.ts';
import type { Beaten } from './rivalProgress.ts';
import type { PracticeSetup } from './setup.ts';

/**
 * What is kept of a practice match: what it takes to play it again, and a check that it's still the
 * same match (ADR-006). The player is always bot A, on the map `arena-1`.
 */
export const practiceMatchSchema = z.strictObject({
  seed: seedSchema,
  opponent: opponentSchema,
  /** The player's bot, by the name it had. */
  name: botNameSchema,
  script: matchScriptSchema,
  engineVersion: engineVersionSchema,
  /** Changes if any of what the replay shows would be different: see `checksumOf`. */
  checksum: z.string().regex(/^[\da-f]{8}$/),
});
export type PracticeMatch = z.infer<typeof practiceMatchSchema>;

type Sides = Pick<PracticeMatch, 'seed' | 'opponent' | 'script'>;

/**
 * FNV-1a, 32 bits. It notices a changed engine or bot, which is all it's for. SHA-256, as for ranked
 * matches, would need a secure context, and nobody gains from a false replay in their own browser.
 */
export function checksum(ascii: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < ascii.length; index += 1) {
    hash = Math.imul(hash ^ ascii.charCodeAt(index), 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/** Plays a match, always the same way. `null` if the player's script can't run. */
export function playPractice(
  { seed, opponent, script }: Sides,
  engineVersion: EngineVersion = ENGINE_VERSION,
): MatchOutput | null {
  const program = programToRun(script.content);
  if (!program) return null;
  const scripts = { A: program, B: opponentProgram(opponent) };
  return playMatch({ map: arena1, seed, scripts }, engineVersion);
}

/**
 * The checksum of everything a replay shows that isn't stored with the match. The log alone isn't
 * enough: it has no walls, and a changed bot often plays the same match. The traces have what both
 * scripts did and read. The opponent's program is there for the parts that didn't run, since the
 * player can read those too.
 */
const checksumOf = ({ log, traces }: MatchOutput, opponent: PracticeMatch['opponent']) =>
  checksum(serializeLog(log) + JSON.stringify([arena1, opponentProgram(opponent), traces]));

type Result = EventLog['result'];

/** Plays a new match with a script as it is now. `null` if it can't run, or has nothing to run. */
export function newMatch(
  id: string,
  { name, content }: Script,
  { seed, opponent }: PracticeSetup,
): { match: PracticeMatch; result: Result } | null {
  // Without a draft, which wouldn't have run.
  const ran = content.type === 'text' ? content : { type: content.type, program: content.program };
  const sides = { seed, opponent, script: { id, content: ran } };
  const program = programToRun(content);
  const played = program && program.body.length > 0 ? playPractice(sides) : null;
  if (!played) return null;
  const checksum = checksumOf(played, opponent);
  return {
    match: { ...sides, name, engineVersion: ENGINE_VERSION, checksum },
    result: played.log.result,
  };
}

const outcomes = { A: 'win', B: 'loss', none: 'draw' } as const;
/** How a practice match went for the player, who is always bot A. */
export const outcomeOf = ({ winner }: Pick<Result, 'winner'>): Outcome =>
  outcomes[winner ?? 'none'];

/**
 * Plays a stored match again, as the engine that it was played with. `null` if the replay would no
 * longer show what the player saw.
 */
export function playAgain(match: PracticeMatch): MatchOutput | null {
  if (!isEngineVersion(match.engineVersion)) return null;
  const played = playPractice(match, match.engineVersion);
  return played && checksumOf(played, match.opponent) === match.checksum ? played : null;
}

export const namesOf = ({ name, opponent }: PracticeMatch): Cast['names'] => ({
  A: name,
  B: opponentName(opponent),
});

/**
 * Who is who. This is the one place that says which side is the player's, which is built-in, and
 * whether the player may see a rival's script by now.
 */
export function castOf(match: PracticeMatch, beaten: Beaten): Cast {
  const { opponent } = match;
  const cast = { names: namesOf(match), you: 'A' } as const;
  const rival = findRival(opponent);
  if (rival) return { ...cast, rival: { B: { id: rival.id, isBeaten: beaten.has(rival.id) } } };
  return { ...cast, builtIn: { B: findBuiltInBot(opponent)?.id } };
}
