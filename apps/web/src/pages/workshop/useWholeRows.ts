import { useEffect, useEffectEvent, useLayoutEffect, useRef } from 'react';

/** Below the last row, for the ring around a button that has the focus: the list's padding. */
const RING = 6;

/**
 * For a list that can have more rows than its box has room for. The list then ends after a whole
 * row, so that nothing is cut through, and `more` says how many are below.
 */
export function useWholeRows() {
  const list = useRef<HTMLUListElement>(null);
  /** Only this hook writes in it, since what it says depends on what was drawn. */
  const more = useRef<HTMLParagraphElement>(null);

  /** The bottom of each row, from the top of all that the list has. */
  const bottoms = (rows: HTMLUListElement) => {
    const top = rows.getBoundingClientRect().top - rows.scrollTop;
    return [...rows.children].map((row) => row.getBoundingClientRect().bottom - top);
  };
  const count = () => {
    if (!list.current || !more.current) return;
    const seen = list.current.scrollTop + list.current.clientHeight;
    const below = bottoms(list.current).filter((bottom) => bottom > seen + 1).length;
    // It keeps its line at the end, or the list would grow under the pointer.
    more.current.textContent = below > 0 ? `${below} more below` : 'No more below';
  };
  const fit = () => {
    const [rows, note] = [list.current, more.current];
    if (!rows || !note) return;
    const { scrollTop } = rows;
    rows.style.maxHeight = '';
    note.hidden = true;
    note.textContent = '';
    if (rows.scrollHeight > rows.clientHeight) {
      note.hidden = false;
      count();
      const last = bottoms(rows).findLast((bottom) => bottom + RING <= rows.clientHeight);
      if (last !== undefined) rows.style.maxHeight = `${last + RING}px`;
    }
    rows.scrollTop = scrollTop;
    if (!note.hidden) count();
  };

  useLayoutEffect(fit);
  const refit = useEffectEvent(fit);
  useEffect(() => {
    const box = list.current?.parentElement?.parentElement;
    if (!box) return;
    const observer = new ResizeObserver(() => {
      refit();
    });
    observer.observe(box);
    return () => {
      observer.disconnect();
    };
  }, []);
  return { list, more, count };
}
