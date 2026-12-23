import { useSyncExternalStore } from 'react';
import { ScriptStore, type Snapshot } from './store.ts';

/** The one store of this tab. */
export const scriptStore = new ScriptStore(() => window.localStorage, window);

export function useScripts(): Snapshot {
  return useSyncExternalStore(scriptStore.subscribe, scriptStore.getSnapshot);
}
