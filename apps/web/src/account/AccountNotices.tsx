import type { SignInError } from '@bot-arena/contracts';
import { useEffect, useState } from 'react';
import { Button } from '../ui/Button.tsx';
import { Notice } from '../ui/Notice.tsx';
import { SignInLink } from './SignInLink.tsx';
import { useAccount } from './useAccount.ts';

/** How long to wait for the reason, in milliseconds. */
const TIMEOUT = 5_000;

/** Whether the server says that nobody can sign in, so that trying again makes no sense. */
async function isSignInMissing(signal: AbortSignal): Promise<boolean> {
  try {
    const response = await fetch('/api/health', {
      signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT)]),
    });
    const { database, signIn } = (await response.json()) as Record<string, unknown>;
    return database === 'not-configured' || (signIn !== undefined && signIn !== 'configured');
  } catch {
    return false;
  }
}

/** Says why signing in didn't work, to a player who just came back from trying. */
export function SignInNotice({ error, onClose }: { error: SignInError; onClose: () => void }) {
  const account = useAccount();
  /** `null` until the server has said. */
  const [isMissing, setIsMissing] = useState(error === 'cancelled' ? false : null);
  useEffect(() => {
    if (error === 'cancelled') return;
    const stopped = new AbortController();
    void isSignInMissing(stopped.signal).then((answer) => {
      if (!stopped.signal.aborted) setIsMissing(answer);
    });
    return () => {
      stopped.abort();
    };
  }, [error]);

  // Such as the second of two tabs, or Back to a sign-in that worked.
  if (account.kind === 'signed-in' || account.kind === 'loading' || isMissing === null) return null;
  const message = isMissing
    ? 'Signing in isn’t available on this site right now. You can still build bots and run practice matches.'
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

export const SignOutNotice = () => (
  <Notice message="You couldn’t be signed out, so you’re still signed in. Check your connection and try again." />
);
