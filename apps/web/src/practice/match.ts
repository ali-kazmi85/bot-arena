import { arena1, botNameSchema, engineVersionSchema, seedSchema } from '@bot-arena/contracts';
import { ENGINE_VERSION, playMatch, serializeLog, type MatchOutput } from '@bot-arena/engine';
import { builtInPrograms } from '@bot-arena/script';
import { findBuiltInBot } from '@bot-arena/script/bots';
import { z } from 'zod';
import type { Cast } from '../replay/cast.ts';
import { matchScriptSchema } from '../replay/matchScript.ts';
import { programToRun, type Script } from '../scripts/content.ts';
import { opponentSchema, type PracticeSetup } from './setup.ts';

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
  /** The checksum of the canonical log. */
  log: z.string().regex(/^[\da-f]{8}$/),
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
export function playPractice({ seed, opponent, script }: Sides): MatchOutput | null {
  const program = programToRun(script.content);
  if (!program) return null;
  return playMatch({
    map: arena1,
    seed,
    scripts: { A: program, B: builtInPrograms[opponent] },
  });
}

/** Plays a new match with a script as it is now. `null` if it can't run, or has nothing to run. */
export function newMatch(
  id: string,
  { name, content }: Script,
  { seed, opponent }: PracticeSetup,
): PracticeMatch | null {
  // Without a draft, which wouldn't have run.
  const ran = content.type === 'text' ? content : { type: content.type, program: content.program };
  const sides = { seed, opponent, script: { id, content: ran } };
  const program = programToRun(content);
  const played = program && program.body.length > 0 ? playPractice(sides) : null;
  if (!played) return null;
  const log = checksum(serializeLog(played.log));
  return { ...sides, name, engineVersion: ENGINE_VERSION, log };
}

/** Plays a stored match again. `null` if that no longer gives the match that the player saw. */
export function playAgain(match: PracticeMatch): MatchOutput | null {
  const played = playPractice(match);
  return played && checksum(serializeLog(played.log)) === match.log ? played : null;
}

/** Who is who. This is the one place that says which side is the player's and which is built-in. */
export const castOf = ({ name, opponent }: PracticeMatch): Cast => ({
  names: { A: name, B: findBuiltInBot(opponent)?.name ?? opponent },
  you: 'A',
  builtIn: { B: opponent },
});
