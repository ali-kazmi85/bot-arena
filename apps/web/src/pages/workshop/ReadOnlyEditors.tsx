import type { Program } from '@bot-arena/contracts';
import { textOf } from '../../scripts/content.ts';
import type { EditorProps } from './editor.ts';
import styles from './ReadOnlyEditors.module.css';

/* These hold the editors' places until #18 and #19 build them. */

export function BlockEditor({ initial }: EditorProps<Program>) {
  return <ReadOnly text={textOf({ type: 'blocks', program: initial })} />;
}

export function TextEditor({ initial }: EditorProps<string>) {
  return <ReadOnly text={initial} />;
}

function ReadOnly({ text }: { text: string }) {
  return (
    <div className={styles.script}>
      <p>You can’t edit scripts here yet. This is what it says:</p>
      <pre>{text}</pre>
    </div>
  );
}
