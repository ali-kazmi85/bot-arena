import { useMemo, useSyncExternalStore } from 'react';
import { Unseen } from './unseen.ts';

/** What this browser has still to show. */
export const unseen = new Unseen(() => window.localStorage, window);

/** How many of a version's results have been seen, or `undefined` if that's all of them. */
export const useShownOf = (id: string) =>
  useSyncExternalStore(unseen.subscribe, () => unseen.shownOf(id));

/** The same for every version that has some left. */
export function useUnseen(): ReadonlyMap<string, number> {
  // As text, which is the same until something changes.
  const text = useSyncExternalStore(unseen.subscribe, () =>
    JSON.stringify(unseen.all().map(({ id, shown }) => [id, shown])),
  );
  return useMemo(() => new Map(JSON.parse(text) as [string, number][]), [text]);
}
