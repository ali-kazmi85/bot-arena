import { useEffect, useState } from 'react';

/** Where the window has to be to show all of an element, or `null` if it does already. */
function placeFor(element: Element): number | null {
  const { top, bottom } = element.getBoundingClientRect();
  const margin = parseFloat(getComputedStyle(element).scrollMarginTop) || 0;
  const above = top - margin;
  const below = bottom + margin - window.innerHeight;
  if (above >= 0 && below <= 0) return null;
  // Its top, if there isn't room for all of it.
  return window.scrollY + (above < 0 ? above : Math.min(above, below));
}

/** Scrolls the page along with something, until the player scrolls by themselves. */
class Guide {
  private isStopped = true;
  /** Where the page is going, and where it was when it last moved. */
  private target: number | null = null;
  private last = 0;

  /** Returns how to stop listening. The guide itself still knows if the player took over. */
  readonly start = (): (() => void) => {
    this.isStopped = false;
    this.target = null;
    this.last = window.scrollY;
    window.addEventListener('scroll', this.look, { passive: true });
    return () => {
      this.look();
      window.removeEventListener('scroll', this.look);
    };
  };

  /** The page's own scrolling only ever gets closer to its target. Anything else is the player. */
  private readonly look = (): void => {
    const { scrollY } = window;
    if (Math.abs(scrollY - this.last) < 1) return;
    const { target } = this;
    const isOwn = target !== null && Math.abs(scrollY - target) <= Math.abs(this.last - target) + 1;
    if (!isOwn) this.isStopped = true;
    this.last = scrollY;
  };

  /** Shows all of an element, or goes to a place. */
  readonly go = (to: Element | number, behavior: ScrollBehavior): void => {
    this.look();
    const place = typeof to === 'number' ? to : placeFor(to);
    if (this.isStopped || place === null) return;
    const end = document.documentElement.scrollHeight - window.innerHeight;
    this.target = Math.max(0, Math.min(place, end));
    window.scrollTo({ top: this.target, behavior });
  };
}

/**
 * Lets a page follow what goes on in it while `isOn`. Once the player scrolls, it's theirs until the
 * next time. The last step can come right after `isOn` ends.
 */
export function useGuidedScroll(isOn: boolean) {
  const [guide] = useState(() => new Guide());
  useEffect(() => (isOn ? guide.start() : undefined), [guide, isOn]);
  return guide.go;
}
