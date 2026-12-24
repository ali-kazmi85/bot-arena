import { useSyncExternalStore } from 'react';
import { practiceStore } from '../practice/store.ts';
import { randomId, ScriptStore, type Snapshot } from './store.ts';
import { unsavedWork } from './unsaved.ts';

/** The one store of this tab. If there's no room for a script, old practice matches make way. */
export const scriptStore = new ScriptStore(
  () => window.localStorage,
  window,
  randomId,
  practiceStore.dropOldest,
);

unsavedWork.exists = () => {
  const { scripts, removed } = scriptStore.getSnapshot();
  const isUnsaved = scripts.some(({ problem }) => problem !== null) || removed.size > 0;
  return isUnsaved || practiceStore.hasUnsaved();
};

export function useScripts(): Snapshot {
  return useSyncExternalStore(scriptStore.subscribe, scriptStore.getSnapshot);
}
