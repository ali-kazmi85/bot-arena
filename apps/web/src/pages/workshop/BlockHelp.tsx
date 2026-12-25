import { useEffect, useId, useRef } from 'react';
import { Button } from '../../ui/Button.tsx';
import styles from './BlockHelp.module.css';
import { LanguageList } from './LanguageList.tsx';

/** What the blocks do, over the workspace, so that nothing moves. Escape closes it too. */
export function BlockHelp({ id, onClose }: { id: string; onClose: () => void }) {
  const headingId = useId();
  const section = useRef<HTMLElement>(null);
  // For the arrow keys, which scroll it, and so that a screen reader starts here.
  useEffect(() => {
    section.current?.focus();
  }, []);
  return (
    <section
      id={id}
      ref={section}
      className={styles.help}
      aria-labelledby={headingId}
      tabIndex={0}
      onKeyDown={({ key }) => {
        if (key === 'Escape') onClose();
      }}
    >
      <div className={styles.heading}>
        <h2 id={headingId}>What the blocks do</h2>
        <Button variant="outline" onClick={onClose}>
          Close
        </Button>
      </div>
      <LanguageList editor="blocks" />
    </section>
  );
}
