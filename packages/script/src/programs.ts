import type { Program } from '@bot-arena/contracts';
import { builtInBots } from './bots.ts';
import type { BuiltInBotId } from './bots.ts';
import { parseScript } from './parser.ts';
import { rivals } from './rivals.ts';
import type { RivalId } from './rivals.ts';

function programOf(id: string, bots: readonly { id: string; text: string }[]): Program {
  const { program } = parseScript(bots.find((bot) => bot.id === id)?.text ?? '');
  if (!program) throw new Error(`The game's bot ${id} has errors in its script.`);
  return program;
}

/** The built-in bots' scripts as ASTs. They are read from the text, so the two can't differ. */
export const builtInPrograms: Record<BuiltInBotId, Program> = {
  charger: programOf('charger', builtInBots),
  sentry: programOf('sentry', builtInBots),
  hunter: programOf('hunter', builtInBots),
};

/** The same for the rivals. */
export const rivalPrograms: Record<RivalId, Program> = {
  patrol: programOf('patrol', rivals),
  collector: programOf('collector', rivals),
  prowler: programOf('prowler', rivals),
};
