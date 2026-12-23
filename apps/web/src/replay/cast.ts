import type { BotId, MatchState } from '@bot-arena/contracts';
import { MAX_HEALTH } from '@bot-arena/contracts';
import { findBuiltInBot, type BuiltInBotId } from '@bot-arena/script/bots';

/** Who the bots are, which the log doesn't say. */
export interface Cast {
  names: Record<BotId, string>;
  /** The viewer's own bot. Without one, both are called by name. */
  you?: BotId | undefined;
  /** Which of them are the game's own bots, whose scripts are public (ADR-009). */
  builtIn?: Partial<Record<BotId, BuiltInBotId>> | undefined;
}

/**
 * Whether the viewer may see a bot's script and what it did: only their own and the game's. This is
 * the one place that decides it, and `openReplay` drops the rest before anything is shown.
 */
export const mayReveal = ({ you, builtIn }: Cast, bot: BotId): boolean =>
  bot === you || findBuiltInBot(builtIn?.[bot]) !== undefined;

export const labelOf = ({ names, you }: Cast, bot: BotId) => (bot === you ? 'You' : names[bot]);

/** The viewer's bot is the yellow triangle, or else the first one is. The other is the pink block. */
export const isTriangle = ({ you = 'A' }: Cast, bot: BotId) => bot === you;

/** Where things are, for people who can't see the grid. */
export function describeState(cast: Cast, { bots, pickups }: MatchState): string {
  const lines = bots.map(({ id, x, y, facing, health }) => {
    const place = `column ${x + 1}, row ${y + 1}, facing ${facing}`;
    return `${labelOf(cast, id)}: ${place}, health ${health} of ${MAX_HEALTH}.`;
  });
  return [...lines, `Energy pickups left: ${pickups.length}.`].join(' ');
}
