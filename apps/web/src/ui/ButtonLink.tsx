import type { ReactNode } from 'react';
import { Link } from 'react-router';
import styles from './ButtonLink.module.css';

interface Props {
  /** Use `main` once per screen. */
  variant: 'main' | 'secondary' | 'outline' | 'text';
  to: string;
  /** Kept in the history entry of the screen it opens. */
  state?: unknown;
  children: ReactNode;
}

/** A link to another screen, drawn as one of the design's buttons. */
export function ButtonLink({ variant, to, state, children }: Props) {
  return (
    <Link className={styles[variant]} to={to} state={state}>
      {children}
    </Link>
  );
}
