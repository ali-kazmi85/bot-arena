import type { BotId, MatchState } from '@bot-arena/contracts';
import { MAX_HEALTH } from '@bot-arena/contracts';
import { findBuiltInBot, type BuiltInBotId } from '@bot-arena/script/bots';
import type { RivalId } from '@bot-arena/script/rivals';

/** Who the bots are, which the log doesn't say. */
export interface Cast {
  names: Record<BotId, string>;
  /** The viewer's own bot. Without one, both are called by name. */
  you?: BotId | undefined;
  /** Which of them are the game's own bots, whose scripts are public (ADR-009). */
  builtIn?: Partial<Record<BotId, BuiltInBotId | undefined>> | undefined;
  /** Which are rivals of practice. Their scripts are shown once they're beaten. */
  rival?: Partial<Record<BotId, { id: RivalId; isBeaten: boolean }>> | undefined;
}

/**
 * Whether the viewer may see a bot's script and what it did: only their own and the game's, and a
 * rival's once it's beaten. This is the one place that decides it, and `openReplay` drops the rest
 * before anything is shown.
 */
export const mayReveal = ({ you, builtIn, rival }: Cast, bot: BotId): boolean =>
  bot === you || findBuiltInBot(builtIn?.[bot]) !== undefined || rival?.[bot]?.isBeaten === true;

/** What to add to the name of a bot of the game, since a player's bot can have the same one. */
export const aboutGameBot = ({ builtIn, rival }: Cast, bot: BotId) =>
  builtIn?.[bot] ? 'built-in' : rival?.[bot] && 'rival';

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
