import { useSyncExternalStore } from 'react';

const query = () => window.matchMedia('(prefers-reduced-motion: reduce)');

function subscribe(listener: () => void) {
  const list = query();
  list.addEventListener('change', listener);
  return () => {
    list.removeEventListener('change', listener);
  };
}

export const prefersReducedMotion = () => query().matches;

/** Whether the player asked their system for less motion. Follows a change at once. */
export const useReducedMotion = () => useSyncExternalStore(subscribe, prefersReducedMotion);
