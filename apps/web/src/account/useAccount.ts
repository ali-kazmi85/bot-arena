import { useEffect, useSyncExternalStore } from 'react';
import { AccountStore, type Account } from './store.ts';

/** The one store of this tab. */
export const accountStore = new AccountStore({
  fetch: (path, init) => window.fetch(path, init),
  cookies: () => document.cookie,
  now: () => performance.now(),
});

export const useAccount = (): Account =>
  useSyncExternalStore(accountStore.subscribe, accountStore.getSnapshot);

/** Keeps it up to date while the header is there. */
export function useAccountUpdates(): void {
  useEffect(() => {
    const look = () => {
      if (document.visibilityState === 'visible') void accountStore.look();
    };
    look();
    // `pageshow` is for a page that Back brings back as it was.
    document.addEventListener('visibilitychange', look);
    window.addEventListener('pageshow', look);
    window.addEventListener('online', look);
    return () => {
      document.removeEventListener('visibilitychange', look);
      window.removeEventListener('pageshow', look);
      window.removeEventListener('online', look);
    };
  }, []);
}
