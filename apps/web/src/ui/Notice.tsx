import type { ReactNode } from 'react';
import styles from './Notice.module.css';

interface Props {
  message: ReactNode;
  /** Buttons or links that deal with it. */
  children?: ReactNode;
}

/** Tells the player about something that went wrong, and is read out when it appears. */
export function Notice({ message, children }: Props) {
  return (
    <div className={styles.notice} role="alert">
      <p>{message}</p>
      {children}
    </div>
  );
}
