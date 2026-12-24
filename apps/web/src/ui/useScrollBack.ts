import { useEffect } from 'react';
import { useLocation } from 'react-router';

/** How far down each visit to a list was, by its entry in the browser's history. */
const places = new Map<string, number>();

/**
 * Takes the player back to where they were in a long list, after watching something from it. The
 * browser can't, because the list isn't there yet when it tries.
 */
export function useScrollBack(isReady: boolean): void {
  const { key } = useLocation();
  useEffect(() => {
    if (!isReady) return;
    const place = places.get(key);
    if (place !== undefined) window.scrollTo(0, place);
    const remember = () => {
      places.set(key, window.scrollY);
    };
    window.addEventListener('scroll', remember, { passive: true });
    return () => {
      window.removeEventListener('scroll', remember);
    };
  }, [key, isReady]);
}
