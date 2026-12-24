import { useState, type MouseEvent, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { unsavedWork } from '../scripts/unsaved.ts';
import buttons from '../ui/ButtonLink.module.css';
import styles from './Account.module.css';
import { returnTo, returnToOtherTab, signInLink } from './signInLink.ts';
import { askSignInState, type SignInState } from './signInState.ts';

interface Props {
  variant?: 'outline' | 'main';
  /**
   * With it, the link first asks whether signing in can work, and says here if it can't. Without
   * it, a server that is down leaves the player on the browser's own error page.
   */
  onTrouble?: (trouble: Exclude<SignInState, 'ready'> | null) => void;
  children: ReactNode;
}

const isPlain = ({ button, ctrlKey, metaKey, shiftKey, altKey }: MouseEvent) =>
  button === 0 && !ctrlKey && !metaKey && !shiftKey && !altKey;

/**
 * Leads to Google and back to this screen. If this tab has work that couldn't be saved, it opens
 * another one, because leaving would lose that work. This tab then notices the new session.
 */
export function SignInLink({ variant = 'outline', onTrouble, children }: Props) {
  const location = useLocation();
  const [isElsewhere, setIsElsewhere] = useState(false);
  const [isAsking, setIsAsking] = useState(false);

  const follow = async (link: HTMLAnchorElement, report: NonNullable<Props['onTrouble']>) => {
    setIsAsking(true);
    report(null);
    const state = await askSignInState();
    setIsAsking(false);
    // The player may have gone to another screen meanwhile.
    if (!link.isConnected) return;
    if (state === 'ready') window.location.assign(link.href);
    else report(state);
  };

  return (
    <>
      <span className={styles.note} role="status">
        {isElsewhere && 'Opened in a new tab, to keep what isn’t saved here.'}
      </span>
      {/* Not a `Link`: this is the server's address, and the page really has to be left. */}
      <a
        className={buttons[variant]}
        href={signInLink(returnTo(location))}
        aria-disabled={isAsking || undefined}
        onClick={(event) => {
          const link = event.currentTarget;
          const stays = unsavedWork.exists();
          link.href = signInLink(stays ? returnToOtherTab(location) : returnTo(location));
          link.target = stays ? '_blank' : '';
          setIsElsewhere(stays);
          if (stays || !onTrouble || !isPlain(event)) return;
          event.preventDefault();
          if (!isAsking) void follow(link, onTrouble);
        }}
      >
        {isAsking ? 'Opening Google…' : children}
      </a>
    </>
  );
}
