import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Button } from '../ui/Button.tsx';
import styles from './Account.module.css';
import { NameDialog } from './NameDialog.tsx';
import { SignInLink } from './SignInLink.tsx';
import type { Account } from './store.ts';
import { accountStore, useAccount, useAccountUpdates } from './useAccount.ts';

function spoken(account: Account): string {
  switch (account.kind) {
    case 'signed-out':
      return 'You’re signed out.';
    case 'signed-in':
      return account.me.name === null ? 'You’re signed in.' : `Signed in as ${account.me.name}.`;
    case 'loading':
    case 'unavailable':
      return '';
  }
}

/** The end of the header: who is signed in, and what they can do about it. */
export function AccountMenu({
  onSignOutFailed,
}: {
  onSignOutFailed: (hasFailed: boolean) => void;
}) {
  useAccountUpdates();
  const account = useAccount();
  const [isNaming, setIsNaming] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);
  const area = useRef<HTMLDivElement>(null);
  const [first] = useState(account);

  // The button that was used can be gone afterwards, and the focus with it. For a moment, the focus
  // can also be left in a dialog that has just closed.
  const keepFocus = () => {
    const { activeElement } = document;
    if (activeElement !== document.body && activeElement?.checkVisibility()) return;
    area.current?.querySelector<HTMLElement>('a, button')?.focus();
  };
  const wasLeaving = useRef(false);
  useEffect(() => {
    if (wasLeaving.current && !isLeaving) keepFocus();
    wasLeaving.current = isLeaving;
  }, [isLeaving]);

  const signOut = async () => {
    if (isLeaving) return;
    setIsLeaving(true);
    onSignOutFailed(false);
    onSignOutFailed(!(await accountStore.signOut()));
    setIsLeaving(false);
  };
  const signOutButton = (
    <Button variant="outline" aria-disabled={isLeaving} onClick={() => void signOut()}>
      {isLeaving ? 'Signing out…' : 'Sign out'}
    </Button>
  );
  const openDialog = () => {
    setIsNaming(true);
  };

  return (
    <div className={styles.account} ref={area}>
      {/* Not on arrival: a visitor doesn't need to hear that they aren't signed in. */}
      <span className={styles.spoken} role="status">
        {account !== first && spoken(account)}
      </span>
      {account.kind === 'signed-out' && <SignInLink>Sign in</SignInLink>}
      {account.kind === 'loading' && <span className={styles.note}>Loading your account…</span>}
      {account.kind === 'unavailable' && account.retryAfter !== undefined && (
        <span className={styles.note}>Your account comes in a moment</span>
      )}
      {account.kind === 'unavailable' && account.retryAfter === undefined && (
        <>
          <span className={styles.note}>Your account can’t be reached</span>
          <Button variant="outline" onClick={() => void accountStore.look()}>
            Try again
          </Button>
        </>
      )}
      {account.kind === 'signed-in' &&
        (account.me.name === null ? (
          <>
            <Button variant="outline" onClick={openDialog}>
              Choose a name
            </Button>
            {signOutButton}
          </>
        ) : (
          <NameMenu name={account.me.name} onRename={openDialog}>
            {signOutButton}
          </NameMenu>
        ))}
      {isNaming && (
        <NameDialog
          name={account.kind === 'signed-in' ? account.me.name : null}
          onClose={() => {
            setIsNaming(false);
            keepFocus();
          }}
        />
      )}
    </div>
  );
}

/** The player's name, as in the design, which opens what they can do. */
function NameMenu({
  name,
  onRename,
  children,
}: {
  name: string;
  onRename: () => void;
  children: ReactNode;
}) {
  const id = useId();
  const menu = useRef<HTMLDivElement>(null);
  return (
    <>
      {/* The browser opens and closes it, also with Escape or a click elsewhere, and says so. */}
      <button className={styles.name} type="button" popoverTarget={id}>
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M8 1l7 14H1z" fill="var(--color-you)" />
        </svg>
        {name}
      </button>
      <div className={styles.menu} id={id} ref={menu} popover="auto">
        <Button
          variant="outline"
          onClick={() => {
            menu.current?.hidePopover();
            onRename();
          }}
        >
          Change display name
        </Button>
        {children}
      </div>
    </>
  );
}
