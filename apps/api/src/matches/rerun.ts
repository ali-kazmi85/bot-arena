import { engineVersionSchema } from '@bot-arena/contracts';
import type { BotId } from '@bot-arena/contracts';
import { inArray } from 'drizzle-orm';
import type { Database } from '../database/client.ts';
import { versions } from '../database/schema.ts';
import { codeOf } from '../errorCode.ts';
import { play } from '../play.ts';
import type { Played, Setup } from '../play.ts';
import type { StoredMatch } from './read.ts';

/** Both bots' scripts. They're private, so nothing may send or log them unchecked. */
export async function readScripts(
  db: Database['db'],
  { sides }: StoredMatch,
): Promise<Setup['scripts']> {
  const rows = await db
    .select({ id: versions.id, script: versions.script })
    .from(versions)
    .where(inArray(versions.id, [sides.A.versionId, sides.B.versionId]));
  const scriptOf = (bot: BotId) => {
    const row = rows.find(({ id }) => id === sides[bot].versionId);
    if (!row) throw new Error('The version is not there');
    return row.script;
  };
  return { A: scriptOf('A'), B: scriptOf('B') };
}

/**
 * Plays a stored match again. If it doesn't come to what was stored, or can't be played, the reason
 * is logged, with the match's ID and nothing that could be private.
 */
export function rerun(match: StoredMatch, scripts: Setup['scripts']): Played | undefined {
  let problem: string | undefined;
  try {
    const played = play({ ...match, scripts });
    problem = played ? difference(match, played) : missing(match);
    if (!problem) return played;
  } catch (error) {
    // A check's message can have a part of the script in it.
    problem = `could not be played (${codeOf(error)})`;
  }
  console.error(`Replay: match ${match.id} ${problem}.`);
  return undefined;
}

function difference({ logHash, winner, reason, turns }: StoredMatch, played: Played) {
  if (played.hash !== logHash) return 'does not give the log that was stored';
  const { result } = played.log;
  const isSame = result.winner === winner && result.reason === reason && result.turns === turns;
  return isSame ? undefined : 'has another result than the one that was stored';
}

function missing({ engineVersion }: StoredMatch) {
  const version = engineVersionSchema.safeParse(engineVersion).data ?? 'unknown';
  return `needs an engine or a map that is not here (engine ${version})`;
}
