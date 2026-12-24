import type { Ask, Refusal } from '../../ranked/api.ts';

/** The biggest page there is, so that it takes few requests. */
const LOOK_SIZE = 50;
/** How many pages it looks at before it gives up: the 500 places around the first guess. */
export const MAX_LOOKS = 10;

/**
 * Finds a player's place on the leaderboard, which no endpoint says. Their last results have the
 * place from back then, and others' matches move it a little, so it looks there first and then
 * further and further away. One request at a time. `null` if they aren't in all of that, which can be
 * the whole ladder.
 */
export async function findPlace(
  ask: Ask,
  { playerId, guess, signal }: { playerId: string; guess: number; signal: AbortSignal },
): Promise<
  { rank: number } | { rank: null; isAll: boolean } | { refusal: Refusal<'getLeaderboard'> }
> {
  const first = Math.ceil(guess / LOOK_SIZE);
  // The closer of its two neighbours comes first.
  const side = guess % LOOK_SIZE > LOOK_SIZE / 2 || guess % LOOK_SIZE === 0 ? 1 : -1;
  let last = Infinity;
  let looks = 0;
  for (let step = 0; looks < MAX_LOOKS; step += 1) {
    const away = Math.ceil(step / 2);
    // Nothing is left on either side.
    if (first - away < 1 && first + away > last) return { rank: null, isAll: true };
    const page = first + (step % 2 === 1 ? side : -side) * away;
    if (page < 1 || page > last) continue;
    looks += 1;
    const query = { page: String(page), pageSize: String(LOOK_SIZE) };
    const answer = await ask('getLeaderboard', { query, signal });
    if (answer.refusal) return { refusal: answer.refusal };
    const { entries, total } = answer.value;
    const found = entries.find(({ player }) => player.id === playerId);
    if (found) return { rank: found.rank };
    last = Math.ceil(total / LOOK_SIZE);
  }
  return { rank: null, isAll: false };
}
