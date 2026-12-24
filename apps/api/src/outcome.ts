import type { BotId, Outcome } from '@bot-arena/contracts';

/** How a match went for `bot`. */
export function outcomeOf(winner: BotId | null, bot: BotId): Outcome {
  if (winner === null) return 'draw';
  return winner === bot ? 'win' : 'loss';
}
