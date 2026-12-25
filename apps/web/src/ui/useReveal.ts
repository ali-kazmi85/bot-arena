import { useEffect, useEffectEvent } from 'react';
import { useReducedMotion } from '../replay/useReducedMotion.ts';
import { usePageVisible } from './usePageVisible.ts';

interface Reveal {
  /** How many results have been turned over, and how many there are. */
  shown: number;
  total: number;
  /** How long to wait before the next one, in milliseconds. It mustn't depend on any result. */
  pauseBefore: (index: number) => number;
  /** Called with how many are turned over now. The caller keeps it. */
  onShow: (shown: number) => void;
}

/**
 * Turns results over one at a time, and returns how many to show. It waits while the tab is hidden,
 * and stops when the page goes. For a player who asked for less motion, all are there at once.
 */
export function useReveal({ shown, total, pauseBefore, onShow }: Reveal): number {
  const isReduced = useReducedMotion();
  const isVisible = usePageVisible();
  const show = useEffectEvent(onShow);
  const pause = useEffectEvent(pauseBefore);
  useEffect(() => {
    if (shown >= total) return;
    if (isReduced) {
      show(total);
      return;
    }
    if (!isVisible) return;
    const timer = setTimeout(() => {
      show(shown + 1);
    }, pause(shown));
    return () => {
      clearTimeout(timer);
    };
  }, [shown, total, isReduced, isVisible]);
  return isReduced ? total : shown;
}
