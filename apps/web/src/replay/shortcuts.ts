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

/** The player's own list. Others on the page keep their keys. */
const LIST = 'select[data-replay-speed]';

/** Whether a list is open. A browser that can't tell gets `true`, so that it keeps the list's keys. */
const isOpen = (list: HTMLSelectElement) =>
  !CSS.supports('selector(:open)') || list.matches(':open');

/** The design's keys, for the whole page as long as the replay is open. */
export function useShortcuts(playback: Playback) {
  useEffect(() => {
    // A list that the player used with the pointer keeps the focus, but gives the keys back once
    // it's closed. For someone who uses the keyboard, it stays an ordinary list.
    let clicked: HTMLSelectElement | null = null;
    const onPointerDown = ({ target }: PointerEvent) => {
      clicked = target instanceof Element ? target.closest<HTMLSelectElement>(LIST) : null;
    };
    const onChange = ({ target }: Event) => {
      if (target === clicked) clicked?.blur();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const { key } = event;
      let { target } = event;
      if (key === 'Tab') clicked = null;
      if (clicked && target === clicked && !isOpen(clicked)) {
        // These choose another speed.
        if (key === 'ArrowUp' || key === 'ArrowDown') clicked = null;
        else target = null;
      }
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
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('change', onChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('change', onChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [playback]);
}
