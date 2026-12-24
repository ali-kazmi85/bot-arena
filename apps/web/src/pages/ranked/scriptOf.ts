import type { SubmitRequest } from '@bot-arena/contracts';
import { isSame } from '../../ranked/submission.ts';
import { programToRun } from '../../scripts/content.ts';
import { scriptStore } from '../../scripts/useScripts.ts';

/**
 * The script in this browser that a version came from: the one it was submitted from, even if it has
 * changed since, or else one that is still the same. On another device there may be none. Then it's
 * a new block script, because blocks can be copied to text but not the other way.
 */
export function scriptOf(submitted: SubmitRequest, submittedFrom: string | null): string {
  scriptStore.refresh();
  const { scripts } = scriptStore.getSnapshot();
  const found =
    scripts.find(({ id }) => id === submittedFrom) ??
    scripts.find(({ name, content }) => {
      const script = programToRun(content);
      return script && isSame(submitted, { botName: name, script });
    });
  if (found) return found.id;
  const { botName: name, script: program } = submitted;
  return scriptStore.add({ name, content: { type: 'blocks', program } });
}
