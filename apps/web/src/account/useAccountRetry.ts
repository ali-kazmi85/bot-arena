import { useState } from 'react';
import { accountStore, useAccount } from './useAccount.ts';

export const accountIsLimited =
  'The server is getting too many requests right now. Your account comes by itself in a moment.';

/**
 * For a message that the account can't be reached. It stays while the player tries again, so that
 * the button and the keyboard's place on it do too. While the server asks to wait, there is nothing to
 * press: `isLimited` is for a message that says so.
 */
export function useAccountRetry() {
  const account = useAccount();
  const { kind } = account;
  const [isAsking, setIsAsking] = useState(false);
  const onRetry = () => {
    setIsAsking(true);
    void accountStore.look().finally(() => {
      setIsAsking(false);
    });
  };
  const isUnavailable = kind === 'unavailable' || (isAsking && kind === 'loading');
  const isLimited = kind === 'unavailable' && account.retryAfter !== undefined;
  return { isUnavailable, isLimited, isAsking, onRetry };
}
