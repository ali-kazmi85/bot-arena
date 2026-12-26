/** A finger that has gone less far than this, in pixels, may still go either way. */
const UNDECIDED = 10;

/**
 * Keeps the moves of a finger that starts sideways from the browser. Even where nothing can scroll
 * that way, the browser would begin to, go on if the finger lifts while it's moving, and use the next
 * tap, such as on “Step forward”, only to stop that. A finger that starts up or down, or a second
 * one, is the browser's, to scroll or to zoom the page. Returns how to stop.
 */
export function keepSideways(element: HTMLElement): () => void {
  let start: { x: number; y: number } | null = null;
  let isKept = false;
  const onStart = ({ touches: [finger, second] }: TouchEvent) => {
    start = finger && !second ? { x: finger.clientX, y: finger.clientY } : null;
    isKept = false;
  };
  const onMove = (event: TouchEvent) => {
    const [finger] = event.touches;
    if (start && finger) {
      const across = Math.abs(finger.clientX - start.x);
      const down = Math.abs(finger.clientY - start.y);
      if (Math.max(across, down) < UNDECIDED) return;
      // From here on it's decided, wherever the finger goes.
      isKept = across > down;
      start = null;
    }
    if (isKept && event.cancelable) event.preventDefault();
  };
  element.addEventListener('touchstart', onStart, { passive: true });
  element.addEventListener('touchmove', onMove, { passive: false });
  return () => {
    element.removeEventListener('touchstart', onStart);
    element.removeEventListener('touchmove', onMove);
  };
}
