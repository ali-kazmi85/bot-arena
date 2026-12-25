import { MATCHES_PER_SERIES, type MatchList, type Version } from '@bot-arena/contracts';
import type { Ask, Refusal } from './api.ts';

/** The matches whose results the player hasn't seen, each with the version that turns them over. */
export type FaceDown = ReadonlyMap<string, string>;

/** A list of matches, and the versions that have results which the player may not have seen. */
interface Listed extends MatchList {
  versions: readonly Version[];
}

/**
 * Loads a page of a player's matches. For each version in `unseen` it also asks which matches are its
 * own, and only after the list, so that a series that ends meanwhile can't be missing. A version that
 * the server doesn't have for this player is someone else's, or gone, and hides nothing. If it can't
 * say, there is no list, because that could tell what is still a secret.
 */
export async function loadMatches(
  ask: Ask,
  query: Record<string, string>,
  unseen: () => readonly string[],
  signal: AbortSignal,
): Promise<
  | { value: Listed; refusal?: never }
  | { value?: never; refusal: Refusal<'listMatches'> | Refusal<'getVersion'> }
> {
  const list = await ask('listMatches', { query, signal });
  if (list.refusal) return list;
  const versions: Version[] = [];
  if (list.value.matches.length > 0) {
    const answers = await Promise.all(unseen().map((id) => ask('getVersion', { id, signal })));
    for (const { value, refusal } of answers) {
      if (value) versions.push(value);
      else if (refusal.error !== 'not-found' && refusal.error !== 'invalid-request') {
        return { refusal };
      }
    }
  }
  return { value: { ...list.value, versions } };
}

/** `seen` has how many matches of each version were turned over, unless that's all of them. */
export function faceDownIn(
  versions: readonly Version[],
  seen: ReadonlyMap<string, number>,
): FaceDown {
  return new Map(
    versions.flatMap(({ id, ranking }) =>
      ranking.series.flatMap(({ matches }, row) =>
        matches.flatMap((match, index): [string, string][] =>
          row * MATCHES_PER_SERIES + index < (seen.get(id) ?? Infinity) ? [] : [[match.id, id]],
        ),
      ),
    ),
  );
}
