import { useEffect, useRef, type RefObject } from 'react';
import { useReducedMotion } from '../../replay/useReducedMotion.ts';

const isInWindow = (element: Element) => {
  const { top, bottom } = element.getBoundingClientRect();
  return bottom > 0 && top < window.innerHeight;
};

/**
 * Keeps the row of a table in the window that is being turned over, and at the end goes to the top of
 * the page, where the rating is. A player who has scrolled the last row away is left alone. `row`
 * counts from 0, and is `null` when nothing is turned over.
 */
export function useFollow(area: RefObject<HTMLElement | null>, row: number | null) {
  const behavior = useReducedMotion() ? 'instant' : 'smooth';
  /** The row before, if there was one. */
  const last = useRef<number | null>(null);
  useEffect(() => {
    const before = last.current;
    if (before === row) return;
    last.current = row;
    const rows = area.current?.querySelectorAll('tbody tr') ?? [];
    const lastRow = before === null ? undefined : rows[before];
    if (lastRow && !isInWindow(lastRow)) return;
    if (row === null) window.scrollTo({ top: 0, behavior });
    else rows[row]?.scrollIntoView({ block: 'nearest', behavior });
  }, [area, row, behavior]);
}
