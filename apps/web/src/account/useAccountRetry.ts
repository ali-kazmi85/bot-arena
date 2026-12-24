import { useState } from 'react';
import { accountStore, useAccount } from './useAccount.ts';

/**
 * For a message that the account can't be reached. It stays while the player tries again, so that
 * the button and the keyboard's place on it do too.
 */
export function useAccountRetry() {
  const { kind } = useAccount();
  const [isAsking, setIsAsking] = useState(false);
  const onRetry = () => {
    setIsAsking(true);
    void accountStore.look().finally(() => {
      setIsAsking(false);
    });
  };
  const isUnavailable = kind === 'unavailable' || (isAsking && kind === 'loading');
  return { isUnavailable, isAsking, onRetry };
}
