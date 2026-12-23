import { useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import { downloadText } from '../../scripts/download.ts';
import type { SavedScript, UnreadableScript } from '../../scripts/store.ts';
import { scriptStore, useScripts } from '../../scripts/useScripts.ts';
import { Button } from '../../ui/Button.tsx';
import { ButtonLink } from '../../ui/ButtonLink.tsx';
import { Notice } from '../../ui/Notice.tsx';
import { usePageTitle } from '../../ui/usePageTitle.ts';
import { saveProblems, typeName, unreadableReasons } from './messages.ts';
import { SaveNotice } from './SaveNotice.tsx';
import { DeleteDialog, RenameDialog } from './ScriptDialogs.tsx';
import styles from './ScriptList.module.css';
import { ScriptName } from './ScriptName.tsx';
import { useExport } from './useExport.ts';
import { scriptLink } from './workshopLink.ts';

type Asking =
  { to: 'rename'; script: SavedScript } | { to: 'delete'; script: SavedScript | UnreadableScript };

const nameAndType = ({ name, content }: SavedScript) =>
  `${name}, ${typeName(content.type).toLowerCase()}`;

/** Every script in this browser, with what can be done to each. */
export function ScriptList() {
  usePageTitle('Workshop');
  const { scripts, unreadable, available } = useScripts();
  const { warning, exportScript } = useExport();
  const [asking, setAsking] = useState<(Asking & { turn: number }) | null>(null);
  const [deleted, setDeleted] = useState('');
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const hasScripts = scripts.length + unreadable.length > 0;
  const unsaved = scripts.find((script) => script.problem);

  const ask = (next: Asking) => {
    setDeleted('');
    setAsking((last) => ({ ...next, turn: (last?.turn ?? 0) + 1 }));
  };
  // A dialog hears that it closed a moment after it did, and the player may have opened another.
  const stopAsking = () => {
    setAsking((last) => (last === asking ? null : last));
  };

  return (
    <>
      <SaveNotice script={unsaved} />
      {!unsaved && !available && (
        <Notice message={saveProblems.unavailable}>
          <Button variant="secondary" onClick={scriptStore.refresh}>
            Try again
          </Button>
        </Notice>
      )}
      {warning !== null && <Notice message={warning} />}
      <div className={styles.page}>
        <h1>Workshop</h1>
        <p className={styles.intro}>
          {hasScripts
            ? 'Open a script, or pick a bot to start a new one.'
            : 'Pick a bot to start from.'}
        </p>
        <ButtonLink variant="main" to="/">
          Choose a bot
        </ButtonLink>
        <div className={styles.section} ref={list} tabIndex={-1}>
          <p role="status">{deleted}</p>
          {scripts.length > 0 && <h2 id={`${id}-scripts`}>Your scripts</h2>}
          {scripts.length > 0 && (
            <ul className={styles.list} aria-labelledby={`${id}-scripts`}>
              {scripts.map((script) => (
                <li key={script.id}>
                  <div className={styles.about}>
                    <Link className={styles.name} to={scriptLink(script.id)}>
                      <ScriptName name={script.name} />
                    </Link>
                    <p className={styles.detail}>
                      {typeName(script.content.type)},{' '}
                      {script.problem ? 'not saved' : 'saved in this browser'}
                    </p>
                  </div>
                  <div className={styles.actions}>
                    <Button
                      variant="outline"
                      aria-label={`Rename ${nameAndType(script)}`}
                      onClick={() => {
                        ask({ to: 'rename', script });
                      }}
                    >
                      Rename
                    </Button>
                    <Button
                      variant="outline"
                      aria-label={`Export file of ${nameAndType(script)}`}
                      onClick={() => {
                        exportScript(script);
                      }}
                    >
                      Export file
                    </Button>
                    <Button
                      variant="outline"
                      aria-label={`Delete ${nameAndType(script)}`}
                      onClick={() => {
                        ask({ to: 'delete', script });
                      }}
                    >
                      Delete
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
        {unreadable.length > 0 && (
          <div className={styles.section}>
            <h2 id={`${id}-unreadable`}>Scripts that can’t be read</h2>
            <p className={styles.detail}>
              Nothing was erased, and your other scripts aren’t affected. You can export what is
              stored, or delete it.
            </p>
            <ul className={styles.list} aria-labelledby={`${id}-unreadable`}>
              {unreadable.map((script) => (
                <li key={script.id}>
                  <div className={styles.about}>
                    <p className={styles.name}>
                      <ScriptName name={script.name ?? 'Unknown name'} />
                    </p>
                    <p className={styles.detail}>{unreadableReasons[script.reason]}</p>
                  </div>
                  <div className={styles.actions}>
                    <Button
                      variant="outline"
                      aria-label={`Export data of ${script.name ?? 'unknown name'}`}
                      onClick={() => {
                        downloadText(script.name ?? 'unreadable script', script.raw);
                      }}
                    >
                      Export data
                    </Button>
                    <Button
                      variant="outline"
                      aria-label={`Delete ${script.name ?? 'unknown name'}`}
                      onClick={() => {
                        ask({ to: 'delete', script });
                      }}
                    >
                      Delete
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      {asking?.to === 'rename' && (
        <RenameDialog key={asking.turn} script={asking.script} onClose={stopAsking} />
      )}
      {asking?.to === 'delete' && (
        <DeleteDialog
          key={asking.turn}
          script={asking.script}
          onDeleted={() => {
            setDeleted(`Deleted “${asking.script.name ?? 'the data'}”.`);
          }}
          onClose={() => {
            stopAsking();
            // The button that opened the dialog went with the script.
            if (document.activeElement === document.body) list.current?.focus();
          }}
        />
      )}
    </>
  );
}
