import { createHash } from 'node:crypto';
import { arena1 } from '@bot-arena/contracts';
import type { MatchInput } from '@bot-arena/engine';
import { builtInBots, builtInPrograms } from '@bot-arena/script';

/** Every built-in bot against every other and itself, from both starting positions. */
const pairings = builtInBots.flatMap((a) => builtInBots.map((b) => ({ a, b })));

export interface ListedMatch {
  /** For messages, as in "Charger against Hunter, seed 8f3a2c". */
  name: string;
  input: MatchInput;
}

/**
 * Match number `index`, counted from 0, of the list that belongs to the seed `start`. The pairings
 * take turns, and the seeds are as good as random but the same every time.
 */
export function matchAt(start: string, index: number): ListedMatch {
  const pairing = pairings[index % pairings.length];
  if (!pairing) throw new Error(`There is no match number ${index}.`);
  const { a, b } = pairing;
  const seed = createHash('sha256').update(`${start}:${index}`).digest('hex').slice(0, 6);
  return {
    name: `${a.name} against ${b.name}, seed ${seed}`,
    input: {
      map: arena1,
      seed,
      scripts: { A: builtInPrograms[a.id], B: builtInPrograms[b.id] },
    },
  };
}
