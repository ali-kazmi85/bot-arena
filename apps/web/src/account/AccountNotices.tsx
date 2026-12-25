import type { SignInError } from '@bot-arena/contracts';
import { useEffect, useState } from 'react';
import { Button } from '../ui/Button.tsx';
import { Notice } from '../ui/Notice.tsx';
import { SignInLink } from './SignInLink.tsx';
import { askSignInState, signInIsMissing } from './signInState.ts';
import { useAccount } from './useAccount.ts';

/** Says why signing in didn't work, to a player who just came back from trying. */
export function SignInNotice({ error, onClose }: { error: SignInError; onClose: () => void }) {
  const account = useAccount();
  /** Until the server has said, the message is the one that is nearly always right. */
  const [isMissing, setIsMissing] = useState(false);
  useEffect(() => {
    if (error === 'cancelled') return;
    const stopped = new AbortController();
    void askSignInState(stopped.signal).then((state) => {
      if (!stopped.signal.aborted) setIsMissing(state === 'missing');
    });
    return () => {
      stopped.abort();
    };
  }, [error]);

  // Such as the second of two tabs, or Back to a sign-in that worked.
  if (account.kind === 'signed-in' || account.kind === 'loading') return null;
  const message = isMissing
    ? signInIsMissing
    : error === 'cancelled'
      ? 'You cancelled signing in, so you’re not signed in. Your scripts are still here.'
      : 'Signing in didn’t work, so you’re not signed in. Your scripts are still here.';
  return (
    <Notice message={message}>
      {!isMissing && <SignInLink>Try again</SignInLink>}
      <Button variant="outline" onClick={onClose}>
        Close
      </Button>
    </Notice>
  );
}

/** `isStill` is about the sign-in that couldn't be ended. Another tab can have ended it since. */
export function SignOutNotice({ isStill }: { isStill: () => boolean }) {
  const { kind } = useAccount();
  if (kind === 'signed-out' || !isStill()) return null;
  return (
    <Notice message="You couldn’t be signed out, so you’re still signed in. Check your connection, and try again in a minute." />
  );
}
