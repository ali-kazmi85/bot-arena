import type { ReactNode } from 'react';
import styles from './WorkshopFrame.module.css';

interface Props {
  title: ReactNode;
  /** What kind of script it is and where it's kept, in a few words. */
  description: string;
  /** Buttons at the end of the bar. */
  actions: ReactNode;
  /** Problems to tell the player about, between the bar and the editor. */
  notices: ReactNode;
  editor: ReactNode;
  panel: ReactNode;
}

/** The layout around either editor, from docs/design/02-block-editor.png and 03-text-editor.png. */
export function WorkshopFrame({ title, description, actions, notices, editor, panel }: Props) {
  return (
    <div className={styles.frame}>
      <div className={styles.bar}>
        <div className={styles.title}>
          <h1>{title}</h1>
          <p>{description}</p>
        </div>
        {actions}
      </div>
      {notices}
      <div className={styles.columns}>
        <div className={styles.editor}>{editor}</div>
        <aside className={styles.panel} aria-label="Side panel">
          {panel}
        </aside>
      </div>
    </div>
  );
}
