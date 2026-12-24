import type { KeyboardEvent, MouseEvent } from 'react';

/**
 * What a screen tells the next one about the press that led there. It's not in the router's state,
 * which comes back with a reload, Back and Forward, when it isn't news any more.
 */
export const handover: {
  /** Where the submit screen was opened with a pointer. */
  openedAt: { x: number; y: number } | null;
  /** The version that the player has just submitted. */
  submitted: string | null;
} = { openedAt: null, submitted: null };

/** How far apart two taps on one place can be, in CSS pixels. */
const SAME_PLACE = 24;

/** A click made with the keyboard has no place. */
export const placeOf = ({ detail, clientX: x, clientY: y }: MouseEvent) =>
  detail === 0 ? null : { x, y };

/**
 * Whether a click belongs to an earlier press, whose button did its work and may have made way for
 * another one: the browser says that it's the second of a double click, or it's the first on this
 * screen and just where the pointer opened it. That needs no guess at how fast people click.
 */
export function isEcho(event: MouseEvent): boolean {
  const { openedAt } = handover;
  const place = placeOf(event);
  if (!place) return false;
  handover.openedAt = null;
  const isThere =
    openedAt !== null && Math.hypot(place.x - openedAt.x, place.y - openedAt.y) < SAME_PLACE;
  return event.detail > 1 || isThere;
}

/** Enter, held down, presses a button over and over. Only the first one was meant. */
export function ignoreHeldEnter(event: KeyboardEvent): void {
  if (event.repeat && event.key === 'Enter') event.preventDefault();
}
