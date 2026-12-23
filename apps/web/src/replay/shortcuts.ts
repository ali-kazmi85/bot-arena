import { useEffect } from 'react';
import type { Playback } from './playback.ts';

/** Where keys are for writing or choosing something, or belong to an open dialog. */
const OWN_KEYS = [
  'input:not([type=range], [type=checkbox], [type=button], [type=submit], [type=reset])',
  'textarea, select, dialog, [role=dialog], [role=textbox]',
  '[contenteditable]:not([contenteditable=false])',
].join();
/** What Space presses. */
const PRESSED_BY_SPACE = 'button, summary, input:not([type=range]), [role=button]';

/** The design's keys, for the whole page as long as the replay is open. */
export function useShortcuts(playback: Playback) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const { key, target } = event;
      if (event.defaultPrevented || event.isComposing) return;
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      const element = target instanceof Element ? target : null;
      if (element?.closest(OWN_KEYS)) return;
      if (key === ' ') {
        if (element?.closest(PRESSED_BY_SPACE)) return;
        // Holding it down isn't pressing it many times.
        if (!event.repeat) playback.toggle();
      } else if (key === 'ArrowLeft') playback.goTo(playback.turn - 1);
      else if (key === 'ArrowRight') playback.goTo(playback.turn + 1);
      else if (key === 'Home') playback.goTo(0);
      else if (key === 'End') playback.goTo(playback.lastTurn);
      else return;
      // Otherwise the page scrolls, or the timeline moves once more.
      event.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [playback]);
}
