import type { SavedScript } from '../../scripts/store.ts';
import { scriptStore } from '../../scripts/useScripts.ts';
import { Button } from '../../ui/Button.tsx';
import { Notice } from '../../ui/Notice.tsx';
import { saveProblems } from './messages.ts';
import { ScriptName } from './ScriptName.tsx';

/** Says that changes to a script aren't being saved, and why. Shows nothing if they are. */
export function SaveNotice({ script }: { script: SavedScript | null | undefined }) {
  if (!script?.problem) return null;
  const { name, problem } = script;
  return (
    <Notice
      message={
        problem === 'too-big' ? (
          <>
            “<ScriptName name={name} />” is too big to save, so your changes to it aren’t being
            saved. Make it shorter, or export it to keep it.
          </>
        ) : (
          saveProblems[problem]
        )
      }
    >
      <Button variant="secondary" onClick={scriptStore.refresh}>
        Try again
      </Button>
    </Notice>
  );
}
