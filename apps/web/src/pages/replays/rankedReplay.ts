import {
  botIdSchema,
  type BotId,
  type MatchTrace,
  type Player,
  type Program,
} from '@bot-arena/contracts';
import { builtInBots, findBuiltInBot, type BuiltInBot } from '@bot-arena/script/bots';
import { mayReveal, type Cast } from '../../replay/cast.ts';
import type { Extras } from '../../replay/openReplay.ts';

export type Players = Record<BotId, Player>;
export type Traces = Partial<Record<BotId, MatchTrace>>;

/** Which bot was the signed-in player's, if they played. */
export const sideOf = (players: Players, playerId: string): BotId | undefined =>
  botIdSchema.options.find((bot) => !players[bot].builtIn && players[bot].id === playerId);

/** Who is who, by what everyone may know: display names, and which bots are the game's own. */
export function castOf(players: Players, you: BotId | undefined): Cast {
  const builtInId = ({ builtIn, name }: Player) =>
    builtIn ? builtInBots.find((bot) => bot.name === name)?.id : undefined;
  const [A, B] = [builtInId(players.A), builtInId(players.B)];
  return {
    names: { A: players.A.name, B: players.B.name },
    you,
    builtIn: { ...(A && { A }), ...(B && { B }) },
  };
}

/** The built-in bot that the viewer played against, if it was one. */
export const castOpponent = ({ you, builtIn }: Cast): BuiltInBot | undefined =>
  you && findBuiltInBot(builtIn?.[you === 'A' ? 'B' : 'A']);

/** The bots whose trace the viewer may ask for. */
export const botsToAskFor = (cast: Cast): BotId[] =>
  botIdSchema.options.filter((bot) => mayReveal(cast, bot));

/** What the viewer's own version was, as the server sent it with their trace. */
export function submittedBy({ you }: Cast, traces: Traces) {
  const own = you && traces[you];
  return own && !own.builtIn ? own : null;
}

/** What to show with the log. `openReplay` checks all of it, and drops what the viewer may not see. */
export function extrasOf(cast: Cast, traces: Traces): Extras {
  const submitted = submittedBy(cast, traces);
  return {
    cast,
    traces: { A: traces.A?.trace, B: traces.B?.trace },
    ...(submitted && { script: { id: '', content: blocks(submitted.script) } }),
  };
}

const blocks = (program: Program) => ({ type: 'blocks', program });
