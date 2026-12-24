import { useState, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { unsavedWork } from '../scripts/unsaved.ts';
import buttons from '../ui/ButtonLink.module.css';
import styles from './Account.module.css';
import { returnTo, signInLink } from './signInLink.ts';

/**
 * Leads to Google and back to this screen. If this tab has work that couldn't be saved, it opens
 * another one, because leaving would lose that work. This tab then notices the new session.
 */
export function SignInLink({ children }: { children: ReactNode }) {
  const location = useLocation();
  const [isElsewhere, setIsElsewhere] = useState(false);
  return (
    <>
      <span className={styles.note} role="status">
        {isElsewhere && 'Opened in a new tab, to keep what isn’t saved here.'}
      </span>
      {/* Not a `Link`: this is the server's address, and the page really has to be left. */}
      <a
        className={buttons.outline}
        href={signInLink(returnTo(location))}
        onClick={({ currentTarget }) => {
          const stays = unsavedWork.exists();
          currentTarget.target = stays ? '_blank' : '';
          setIsElsewhere(stays);
        }}
      >
        {children}
      </a>
    </>
  );
}
