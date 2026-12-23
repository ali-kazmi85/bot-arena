import { builtInPrograms, type BuiltInBot } from '@bot-arena/script';
import { sameContent, textOf, type Content } from './content.ts';
import type { ScriptStore } from './store.ts';

/**
 * The ID of a script that is still exactly the built-in bot: one that's already there, so that
 * opening a link again doesn't pile up copies, or else a new one.
 */
export function startFrom(store: ScriptStore, bot: BuiltInBot, type: Content['type']): string {
  const program = builtInPrograms[bot.id];
  const content: Content =
    type === 'blocks' ? { type, program } : { type, text: textOf({ type: 'blocks', program }) };
  store.refresh();
  const untouched = store
    .getSnapshot()
    .scripts.find(
      (script) =>
        script.name.replace(/ \d+$/, '') === bot.name && sameContent(script.content, content),
    );
  return untouched?.id ?? store.add({ name: bot.name, content });
}
