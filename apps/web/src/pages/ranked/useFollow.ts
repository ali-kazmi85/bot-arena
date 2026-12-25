import { useEffect, useRef, type RefObject } from 'react';
import { useReducedMotion } from '../../replay/useReducedMotion.ts';
import { useGuidedScroll } from '../../ui/useGuidedScroll.ts';

/**
 * Keeps the row of a table in the window that is being turned over, and at the end goes to the top of
 * the page, where the rating is, unless the player has scrolled. `row` counts from 0, and is `null`
 * when nothing is turned over.
 */
export function useFollow(area: RefObject<HTMLElement | null>, row: number | null) {
  const behavior = useReducedMotion() ? 'instant' : 'smooth';
  const go = useGuidedScroll(row !== null);
  const last = useRef<number | null>(null);
  useEffect(() => {
    if (last.current === row) return;
    last.current = row;
    const to = row === null ? 0 : area.current?.querySelectorAll('tbody tr')[row];
    if (to !== undefined) go(to, behavior);
  }, [area, row, behavior, go]);
}
