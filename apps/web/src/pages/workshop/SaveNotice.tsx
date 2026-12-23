import type { SaveProblem } from '../../scripts/store.ts';
import { scriptStore } from '../../scripts/useScripts.ts';
import { Button } from '../../ui/Button.tsx';
import { Notice } from '../../ui/Notice.tsx';
import { saveProblems } from './messages.ts';

/** Says that changes aren't being saved, and why. */
export function SaveNotice({ problem }: { problem: SaveProblem | null }) {
  if (!problem) return null;
  return (
    <Notice message={saveProblems[problem]}>
      <Button variant="secondary" onClick={scriptStore.refresh}>
        Try again
      </Button>
    </Notice>
  );
}
