import { useEffect } from 'react';
import { KEY_STEP, type CameraModel } from './cameraModel.ts';
import type { Playback } from './playback.ts';

/** Where keys are for writing or choosing something, or belong to an open dialog. */
const OWN_KEYS = [
  'input:not([type=range], [type=checkbox], [type=button], [type=submit], [type=reset])',
  'textarea, select, dialog, [role=dialog], [role=textbox]',
  '[contenteditable]:not([contenteditable=false])',
].join();
/** What Space presses. In a choice between buttons, the chosen one has nothing left to do. */
const PRESSED_BY_SPACE =
  'button:not([aria-pressed=true]), summary, input:not([type=range]), [role=button]';

/** Around the player's own list and its label. Other lists on the page keep their keys. */
const SPEED = '[data-replay-speed]';

/** The volume keeps every key but Space and Escape, which mean nothing to a slider. */
const VOLUME = '[data-replay-volume]';

/** Whether a list is open. Old browsers that can't tell get `false`. */
const isOpen = (list: HTMLSelectElement) =>
  CSS.supports('selector(:open)') && list.matches(':open');

/** Where a key with Shift moves the orbit camera: around the arena and up, in steps. */
const ORBIT_KEYS = new Map([
  ['ArrowLeft', [-1, 0]],
  ['ArrowRight', [1, 0]],
  ['ArrowUp', [0, 1]],
  ['ArrowDown', [0, -1]],
] as const);

/**
 * The design's keys, for the whole page as long as the replay is open. The cameras have only keys
 * that playback doesn't use, and no letters, which people who speak to their computer could press
 * by accident.
 */
export function useShortcuts(playback: Playback, camera: CameraModel) {
  useEffect(() => {
    // The speed list, from when the player uses it with a pointer until they press Tab. It keeps the
    // focus, but has its own keys only while it's open. Reached by Tab, it has them all the time.
    let clicked: HTMLSelectElement | null = null;
    const onPointerDown = ({ target }: PointerEvent) => {
      const speed = target instanceof Element ? target.closest(SPEED) : null;
      clicked = speed?.querySelector('select') ?? null;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const { key, target } = event;
      if (key === 'Tab') clicked = null;
      if (event.defaultPrevented || event.isComposing) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const isLeft = clicked !== null && target === clicked && !isOpen(clicked);
      const element = target instanceof Element && !isLeft ? target : null;
      if (key === 'Escape' && !event.shiftKey) {
        // A closed list has no use for this key.
        const isUsed = element?.closest(OWN_KEYS);
        if (isUsed && !(isUsed instanceof HTMLSelectElement && !isOpen(isUsed))) return;
        if (camera.name === 'overhead') return;
        camera.choose('overhead');
        event.preventDefault();
        return;
      }
      if (element?.closest(OWN_KEYS)) return;
      if (key !== ' ' && element?.closest(VOLUME)) return;
      if (event.shiftKey) {
        const step = ORBIT_KEYS.get(key as 'ArrowUp');
        if (!step || camera.name !== 'orbit') return;
        camera.orbit(step[0] * KEY_STEP, step[1] * KEY_STEP);
        event.preventDefault();
        return;
      }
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
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [playback, camera]);
}
