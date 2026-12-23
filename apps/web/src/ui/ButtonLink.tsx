import type { MouseEventHandler, ReactNode } from 'react';
import { Link } from 'react-router';
import styles from './ButtonLink.module.css';

interface Props {
  /** Use `main` once per screen. */
  variant: 'main' | 'secondary' | 'outline' | 'text';
  to: string;
  /** Kept in the history entry of the screen it opens. */
  state?: unknown;
  onClick?: MouseEventHandler;
  children: ReactNode;
}

/** A link to another screen, drawn as one of the design's buttons. */
export function ButtonLink({ variant, to, state, onClick, children }: Props) {
  return (
    <Link className={styles[variant]} {...{ to, state, onClick }}>
      {children}
    </Link>
  );
}
