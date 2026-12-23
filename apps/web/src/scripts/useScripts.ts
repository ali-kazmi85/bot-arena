import { useSyncExternalStore } from 'react';
import { practiceStore } from '../practice/store.ts';
import { randomId, ScriptStore, type Snapshot } from './store.ts';

/** The one store of this tab. If there's no room for a script, old practice matches make way. */
export const scriptStore = new ScriptStore(
  () => window.localStorage,
  window,
  randomId,
  practiceStore.dropOldest,
);

export function useScripts(): Snapshot {
  return useSyncExternalStore(scriptStore.subscribe, scriptStore.getSnapshot);
}
