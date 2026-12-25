import { useSyncExternalStore } from 'react';
import { Unseen } from './unseen.ts';

/** What this browser has still to show. */
export const unseen = new Unseen(() => window.localStorage, window);

/** How many of a version's results have been seen, or `undefined` if that's all of them. */
export const useShownOf = (id: string) =>
  useSyncExternalStore(unseen.subscribe, () => unseen.shownOf(id));
