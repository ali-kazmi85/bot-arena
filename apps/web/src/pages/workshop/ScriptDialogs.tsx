import { useId, useState } from 'react';
import { challenges, practiceStore, startTests } from '../../practice/store.ts';
import { isNameTaken, nameProblem } from '../../scripts/names.ts';
import type { SavedScript, UnreadableScript } from '../../scripts/store.ts';
import { scriptStore, useScripts } from '../../scripts/useScripts.ts';
import { Dialog } from '../../ui/Dialog.tsx';
import styles from '../../ui/Field.module.css';
import { typeName } from './messages.ts';
import { ScriptName } from './ScriptName.tsx';

const cantDelete = 'This browser didn’t let the game delete it. It’s still there.';

export function RenameDialog({ script, onClose }: { script: SavedScript; onClose: () => void }) {
  const { scripts } = useScripts();
  const [problem, setProblem] = useState<string | null>(null);
  const id = useId();
  const { type } = script.content;

  const problemWith = (name: string) => {
    const others = scripts.filter((other) => other.content.type === type && other.id !== script.id);
    const taken = others.map((other) => other.name);
    if (!isNameTaken(name, taken)) return nameProblem(name);
    return `You already have a ${typeName(type).toLowerCase()} with this name. Type another one.`;
  };

  return (
    <Dialog
      title={
        <>
          Rename “<ScriptName name={script.name} />”
        </>
      }
      action="Rename"
      onClose={onClose}
      onAction={(form) => {
        const typed = form.get('name');
        const name = typeof typed === 'string' ? typed.trim() : '';
        const found = problemWith(name);
        setProblem(found);
        if (found === null) scriptStore.rename(script.id, name);
        return found === null;
      }}
    >
      <div className={styles.field}>
        <label htmlFor={id}>Name</label>
        <input
          id={id}
          name="name"
          defaultValue={script.name}
          autoComplete="off"
          dir="auto"
          aria-invalid={problem !== null}
          aria-describedby={`${id}-problem`}
        />
        <p className={styles.error} id={`${id}-problem`} role="alert">
          {problem}
        </p>
      </div>
    </Dialog>
  );
}

interface DeleteProps {
  script: SavedScript | UnreadableScript;
  /** Called once it's deleted, before the dialog closes. */
  onDeleted: () => void;
  onClose: () => void;
}

export function DeleteDialog({ script, onDeleted, onClose }: DeleteProps) {
  const [failed, setFailed] = useState(false);
  const [hasCopies] = useState(() =>
    [practiceStore, startTests, challenges].some((store) => store.hasCopyOf(script.id)),
  );
  return (
    <Dialog
      title={
        script.name === null ? (
          'Delete this data?'
        ) : (
          <>
            Delete “<ScriptName name={script.name} />
            ”?
          </>
        )
      }
      action="Delete"
      startOnCancel
      onClose={onClose}
      onAction={() => {
        const deleted =
          'raw' in script ? scriptStore.deleteUnreadable(script) : scriptStore.delete(script.id);
        setFailed(!deleted);
        if (deleted) onDeleted();
        return deleted;
      }}
    >
      <p>You can’t undo this. To keep a copy, export the file first.</p>
      {hasCopies && (
        <p>
          The practice matches you ran with it keep a copy in this browser, until newer matches
          replace them.
        </p>
      )}
      <p className={styles.error} role="alert">
        {failed && cantDelete}
      </p>
    </Dialog>
  );
}
