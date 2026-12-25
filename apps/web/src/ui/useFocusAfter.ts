import { useLayoutEffect, useRef } from 'react';

/**
 * Moves the focus on when the button that has it goes away, so that a keyboard doesn't start at the
 * top of the page again. Spread `button` on the button, and give `target` to what takes the focus.
 */
export function useFocusAfter<Target extends HTMLElement>(isThere: boolean) {
  const target = useRef<Target>(null);
  // React doesn't report the blur of an element that it removes, so this still knows.
  const hadFocus = useRef(false);
  useLayoutEffect(() => {
    if (isThere || !hadFocus.current) return;
    hadFocus.current = false;
    target.current?.focus();
  }, [isThere]);
  const button = {
    onFocus: () => {
      hadFocus.current = true;
    },
    onBlur: () => {
      hadFocus.current = false;
    },
  };
  return { target, button };
}
