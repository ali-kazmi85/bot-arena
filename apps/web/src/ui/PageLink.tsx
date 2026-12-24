import type { ReactNode } from 'react';
import { useHref, useLinkClickHandler } from 'react-router';
import styles from './ButtonLink.module.css';

interface Props {
  /** `null` if there is no such page. */
  to: string | null;
  /** Called when it's followed. */
  onFollow?: () => void;
  children: ReactNode;
}

/**
 * Leads to another page of a list. At either end it stays where it is, without leading anywhere, so
 * that nobody loses the keyboard's place with it.
 */
export function PageLink({ to, onFollow, children }: Props) {
  const href = useHref(to ?? '/');
  const follow = useLinkClickHandler(to ?? '/');
  if (to === null) {
    return (
      <a className={`${styles.outline} ${styles.ended}`} role="link" aria-disabled tabIndex={0}>
        {children}
      </a>
    );
  }
  return (
    <a
      className={styles.outline}
      href={href}
      onClick={(event) => {
        follow(event);
        // The browser opens a new tab or window by itself.
        if (event.defaultPrevented) onFollow?.();
      }}
    >
      {children}
    </a>
  );
}
