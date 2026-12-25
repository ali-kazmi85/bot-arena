import { useEffect, useSyncExternalStore } from 'react';
import { browserClock } from '../ranked/clock.ts';
import { AccountStore, type Account, type SignOutTrouble } from './store.ts';

/** The one store of this tab. */
export const accountStore = new AccountStore({
  fetch: (path, init) => window.fetch(path, init),
  cookies: () => document.cookie,
  setCookie: (cookie) => {
    document.cookie = cookie;
  },
  random: Math.random,
  ...browserClock,
});

export const useAccount = (): Account =>
  useSyncExternalStore(accountStore.subscribe, accountStore.getSnapshot);

export const useSignOutTrouble = (): SignOutTrouble | null =>
  useSyncExternalStore(accountStore.subscribe, accountStore.getSignOutTrouble);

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
    // For two windows side by side, neither of which is ever hidden. Not every browser has it.
    const cookies = 'cookieStore' in window ? window.cookieStore : undefined;
    cookies?.addEventListener('change', look);
    window.addEventListener('focus', look);
    return () => {
      document.removeEventListener('visibilitychange', look);
      window.removeEventListener('pageshow', look);
      window.removeEventListener('online', look);
      cookies?.removeEventListener('change', look);
      window.removeEventListener('focus', look);
    };
  }, []);
}
