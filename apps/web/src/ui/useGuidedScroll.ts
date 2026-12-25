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

/** How long a smooth scroll takes, in milliseconds. */
const DURATION = 400;
/** They scroll, but only from the next frame on. The space bar isn't here, since it presses buttons too. */
const KEYS = ['Home', 'End', 'PageUp', 'PageDown', 'ArrowUp', 'ArrowDown'];

/**
 * Scrolls the page along with something, until the player scrolls by themselves. It moves the page in
 * steps of its own: the browser's smooth scrolling swallows what the player does meanwhile, and
 * nothing tells the two apart.
 */
class Guide {
  private isStopped = true;
  /** Where the page was when this last moved it or looked. */
  private last = 0;
  private frame = 0;

  /** Returns how to stop listening. The guide itself still knows if the player took over. */
  readonly start = (): (() => void) => {
    this.isStopped = false;
    this.last = window.scrollY;
    window.addEventListener('scroll', this.look, { passive: true });
    window.addEventListener('keydown', this.press);
    return () => {
      this.look();
      window.removeEventListener('scroll', this.look);
      window.removeEventListener('keydown', this.press);
    };
  };

  readonly stop = (): void => {
    this.isStopped = true;
    cancelAnimationFrame(this.frame);
  };

  /** Wherever this didn't put the page, the player did. */
  private readonly look = (): void => {
    if (Math.abs(window.scrollY - this.last) >= 1) this.stop();
  };

  private readonly press = ({ key }: KeyboardEvent): void => {
    if (KEYS.includes(key)) this.stop();
  };

  private move(top: number): void {
    window.scrollTo({ top, behavior: 'instant' });
    this.last = window.scrollY;
  }

  /** Shows all of an element, or goes to a place. */
  readonly go = (to: Element | number, behavior: 'instant' | 'smooth'): void => {
    this.look();
    const place = typeof to === 'number' ? to : placeFor(to);
    if (this.isStopped || place === null) return;
    cancelAnimationFrame(this.frame);
    const end = document.documentElement.scrollHeight - window.innerHeight;
    const target = Math.max(0, Math.min(place, end));
    if (behavior === 'instant') {
      this.move(target);
      return;
    }
    const from = window.scrollY;
    let began: number | null = null;
    const step = (now: number) => {
      this.look();
      if (this.isStopped) return;
      began ??= now;
      const left = Math.max(0, 1 - (now - began) / DURATION);
      // Fast at first, and slower towards the end.
      this.move(target + (from - target) * left ** 3);
      if (left > 0) this.frame = requestAnimationFrame(step);
    };
    this.frame = requestAnimationFrame(step);
  };
}

/**
 * Lets a page follow what goes on in it while `isOn`. Once the player scrolls, it's theirs until the
 * next time. The last step can come right after `isOn` ends.
 */
export function useGuidedScroll(isOn: boolean) {
  const [guide] = useState(() => new Guide());
  // The last scroll can still be going on when the page is left.
  useEffect(() => guide.stop, [guide]);
  useEffect(() => (isOn ? guide.start() : undefined), [guide, isOn]);
  return guide.go;
}
