import { useEffect, useState, useSyncExternalStore } from 'react';
import { useLocation } from 'react-router';
import { browserClock } from './clock.ts';
import { Loader, type Failure } from './loader.ts';

/**
 * Loads what `key` stands for, and keeps showing the one before until it's there. Following a link to
 * the page that is open already loads it again. `load` is only
 * taken over once, so give the component a `key` of its own if it's about a player.
 */
export function useLoader<Value, Reason extends Failure>(
  key: string,
  load: ConstructorParameters<typeof Loader<Value, Reason>>[1],
) {
  const [loader] = useState(() => new Loader(browserClock, load));
  const loaded = useSyncExternalStore(loader.subscribe, loader.getSnapshot);
  const { key: visit } = useLocation();
  useEffect(() => {
    loader.want(key, visit);
  }, [loader, key, visit]);
  // Until the loader hears of a new key or visit, what it says about the old one doesn't count.
  const isHeard = loaded.key === key && loaded.visit === visit;
  return {
    shown: loaded.shown,
    isCurrent: isHeard && loaded.isCurrent,
    refusal: isHeard ? loaded.refusal : null,
    isAsking: loaded.isAsking,
    retry: loader.retry,
  };
}
