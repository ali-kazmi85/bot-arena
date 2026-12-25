import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router';
import { SignInLink } from '../../account/SignInLink.tsx';
import type { Account } from '../../account/store.ts';
import { accountStore, useAccount } from '../../account/useAccount.ts';
import { pauseAfter } from '../../ranked/pauses.ts';
import { MessagePage } from '../../ui/MessagePage.tsx';
import { FollowVersion } from './FollowVersion.tsx';
import { CutOff, Limited, Loading } from './VersionMessages.tsx';

/**
 * Design 06-ranked-result, and before that the ranking's progress, at one address. What it shows
 * belongs to the player who is signed in, and goes with them.
 */
export function VersionPage() {
  const { id = '' } = useParams();
  const account = useAccount();
  switch (account.kind) {
    case 'signed-in':
      return <FollowVersion key={`${account.me.id} ${id}`} id={id} />;
    case 'signed-out':
      return (
        <MessagePage
          title="Sign in to see this"
          message="Only the player who submitted a version can see how its ranking is going and its results. The ranking goes on without you."
        >
          <SignInLink variant="main">Sign in with Google</SignInLink>
        </MessagePage>
      );
    case 'loading':
    case 'unavailable':
      return <Waiting account={account} />;
  }
}

/** Until the server says who is signed in. If it can't, it's asked again, less and less often. */
function Waiting({ account }: { account: Extract<Account, { kind: 'loading' | 'unavailable' }> }) {
  /** The last trouble stays on the screen while it's asking again. */
  const [last, setLast] = useState(account);
  if (account.kind === 'unavailable' && last !== account) setLast(account);
  const failures = useRef(0);
  useEffect(() => {
    // If it asked to wait, the store goes on by itself.
    if (account.kind !== 'unavailable' || account.retryAfter !== undefined) return;
    const isHidden = document.visibilityState === 'hidden';
    const pause = pauseAfter(failures.current, undefined, isHidden);
    failures.current += 1;
    const timer = setTimeout(() => void accountStore.look(), pause);
    return () => {
      clearTimeout(timer);
    };
  }, [account]);
  if (last.kind === 'loading') return <Loading />;
  if (last.retryAfter !== undefined) return <Limited />;
  return <CutOff onRetry={() => void accountStore.look()} />;
}
