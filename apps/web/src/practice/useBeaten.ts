import { useSyncExternalStore } from 'react';
import { RivalProgress } from './rivalProgress.ts';

/** The progress in this browser. */
export const rivalProgress = new RivalProgress(() => window.localStorage, window);

/** The rivals that are beaten, also in another tab. */
export const useBeaten = () =>
  useSyncExternalStore(rivalProgress.subscribe, rivalProgress.getSnapshot);
