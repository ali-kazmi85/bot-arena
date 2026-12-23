import type { EditorProps } from './editor.ts';
import styles from './TextEditor.module.css';

/** Holds the text editor's place until #19 builds it. */
export function TextEditor({ initial }: EditorProps<string>) {
  return (
    <div className={styles.script}>
      <p>You can’t edit text scripts here yet. This is what it says:</p>
      <pre>{initial}</pre>
    </div>
  );
}
