import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '../ui/Button.tsx';
import styles from './Account.module.css';
import { NameDialog } from './NameDialog.tsx';
import { SignInLink } from './SignInLink.tsx';
import type { Account } from './store.ts';
import { accountStore, useAccount, useAccountUpdates } from './useAccount.ts';

type Trouble = Extract<Account, { kind: 'unavailable' }>;

const troubleText = ({ retryAfter }: Trouble) =>
  retryAfter === undefined ? 'Your account can’t be reached' : 'Your account comes in a moment';

/** What only a screen reader hears, because the header shows it in another way. */
function spoken(account: Account): string {
  if (account.kind === 'signed-out') return 'You’re signed out.';
  if (account.kind !== 'signed-in') return '';
  return account.me.name === null ? 'You’re signed in.' : `Signed in as ${account.me.name}.`;
}

/** The end of the header: who is signed in, and what they can do about it. */
export function AccountMenu({
  onSignOutFailed,
}: {
  /** With the sign-in that it's about, or `null` when the player tries again. */
  onSignOutFailed: (isStill: (() => boolean) | null) => void;
}) {
  useAccountUpdates();
  const account = useAccount();
  const [isNaming, setIsNaming] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);
  const area = useRef<HTMLDivElement>(null);
  const [first] = useState(account);
  /** Stays while the account is asked for again, by the player or by a screen that goes on trying. */
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  const nextTrouble =
    account.kind === 'unavailable' ? account : account.kind === 'loading' ? trouble : null;
  if (nextTrouble !== trouble) setTrouble(nextTrouble);
  /** Whether the player pressed “Try again”, which has to show at once. */
  const [isRetrying, setIsRetrying] = useState(false);
  const retry = () => {
    if (isRetrying) return;
    setIsRetrying(true);
    void accountStore.look().finally(() => {
      setIsRetrying(false);
    });
  };
  const isLoading = account.kind === 'loading' && (isRetrying || !trouble);
  const note = isLoading ? 'Loading your account…' : trouble && troubleText(trouble);

  // The button that was used can be gone afterwards, and the focus with it. For a moment, the focus
  // can also be left in a dialog that has just closed.
  const keepFocus = () => {
    const { activeElement } = document;
    if (activeElement !== document.body && activeElement?.checkVisibility()) return;
    (area.current?.querySelector<HTMLElement>('a, button') ?? area.current)?.focus();
  };
  /** What had the focus in here last. React doesn't report the blur of an element that it removes. */
  const focused = useRef<Element | null>(null);
  useLayoutEffect(() => {
    if (!focused.current || focused.current.isConnected) return;
    focused.current = null;
    keepFocus();
  }, [account]);
  const wasLeaving = useRef(false);
  useEffect(() => {
    if (wasLeaving.current && !isLeaving) keepFocus();
    wasLeaving.current = isLeaving;
  }, [isLeaving]);

  const signOut = async () => {
    if (isLeaving) return;
    setIsLeaving(true);
    onSignOutFailed(null);
    const isStill = accountStore.hold();
    if (!(await accountStore.signOut())) onSignOutFailed(isStill);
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
    <div
      className={styles.account}
      ref={area}
      tabIndex={-1}
      onFocus={({ target }) => {
        focused.current = target;
      }}
      onBlur={() => {
        focused.current = null;
      }}
    >
      {/* Here from the start, because a screen reader only hears what changes in it. Not on arrival:
          a visitor doesn't need to hear that they aren't signed in. */}
      <span className={note === null ? styles.spoken : styles.note} role="status">
        {note ?? (account !== first && spoken(account))}
      </span>
      {account.kind === 'signed-out' && <SignInLink>Sign in</SignInLink>}
      {trouble && trouble.retryAfter === undefined && (
        <Button variant="outline" aria-disabled={isRetrying} onClick={retry}>
          Try again
        </Button>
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
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  // The header can have several rows, and the name two lines. The rest is for the focus ring.
  const place = () => {
    if (!button.current || !menu.current) return;
    const { bottom } = button.current.getBoundingClientRect();
    menu.current.style.top = `${bottom + window.scrollY + 6}px`;
  };
  useEffect(() => {
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('resize', place);
    };
  }, []);
  return (
    <>
      {/* The browser opens and closes it, also with Escape or a click elsewhere, and says so. */}
      <button className={styles.name} type="button" ref={button} popoverTarget={id}>
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M8 1l7 14H1z" fill="var(--color-you)" />
        </svg>
        {name}
      </button>
      <div className={styles.menu} id={id} ref={menu} popover="auto" onBeforeToggle={place}>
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
