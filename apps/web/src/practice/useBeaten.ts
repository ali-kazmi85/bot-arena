import { useSyncExternalStore } from 'react';
import { RivalProgress } from './rivalProgress.ts';
import { makeRoomForProgress } from './store.ts';

/** The progress in this browser. */
export const rivalProgress = new RivalProgress(
  () => window.localStorage,
  window,
  () => makeRoomForProgress(),
);

/** The rivals that are beaten, also in another tab. */
export const useBeaten = () =>
  useSyncExternalStore(rivalProgress.subscribe, rivalProgress.getSnapshot);
