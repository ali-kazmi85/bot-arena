import { useSyncExternalStore } from 'react';
import { challenges, dropOldestMatch, practiceStore, startTests } from '../practice/store.ts';
import { randomId, ScriptStore, type Snapshot } from './store.ts';
import { openScripts } from './presence.ts';
import { unsavedWork } from './unsaved.ts';

/** The one store of this tab. If there's no room for a script, old practice matches make way. */
export const scriptStore = new ScriptStore(
  () => window.localStorage,
  window,
  randomId,
  dropOldestMatch,
);

unsavedWork.exists = () => {
  const { scripts, removed } = scriptStore.getSnapshot();
  const isUnsaved = scripts.some(({ problem }) => problem !== null) || removed.size > 0;
  return (
    isUnsaved || practiceStore.hasUnsaved() || startTests.hasUnsaved() || challenges.hasUnsaved()
  );
};
openScripts.exist = () => scriptStore.getSnapshot().scripts.length > 0;

export function useScripts(): Snapshot {
  return useSyncExternalStore(scriptStore.subscribe, scriptStore.getSnapshot);
}
