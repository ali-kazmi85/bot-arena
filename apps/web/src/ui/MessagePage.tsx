import type { ReactNode } from 'react';
import styles from './MessagePage.module.css';
import { usePageTitle } from './usePageTitle.ts';

interface Props {
  title: string;
  message: ReactNode;
  /** Links to what the player can do next. */
  children: ReactNode;
}

/** A screen that only says something and offers a way on. */
export function MessagePage({ title, message, children }: Props) {
  usePageTitle(title);
  return (
    <div className={styles.page}>
      <h1>{title}</h1>
      <p>{message}</p>
      <div className={styles.actions}>{children}</div>
    </div>
  );
}
