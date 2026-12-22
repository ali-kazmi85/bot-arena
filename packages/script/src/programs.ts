import type { Program } from '@bot-arena/contracts';
import { builtInBots } from './bots.ts';
import type { BuiltInBotId } from './bots.ts';
import { parseScript } from './parser.ts';

function programOf(id: BuiltInBotId): Program {
  const { program } = parseScript(builtInBots.find((bot) => bot.id === id)?.text ?? '');
  if (!program) throw new Error(`The built-in bot ${id} has errors in its script.`);
  return program;
}

/** The built-in bots' scripts as ASTs. They are read from the text, so the two can't differ. */
export const builtInPrograms: Record<BuiltInBotId, Program> = {
  charger: programOf('charger'),
  sentry: programOf('sentry'),
  hunter: programOf('hunter'),
};
