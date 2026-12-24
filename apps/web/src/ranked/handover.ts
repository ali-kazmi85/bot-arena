import type { KeyboardEvent } from 'react';

/**
 * What the submit screen tells the next one. It's not in the router's state, which comes back with
 * a reload, Back and Forward, when it isn't news any more.
 */
export const handover: {
  /** The version that the player has just submitted. */
  submitted: string | null;
} = { submitted: null };

/** Enter, held down, presses a button over and over. Only the first one was meant. */
export function ignoreHeldEnter(event: KeyboardEvent): void {
  if (event.repeat && event.key === 'Enter') event.preventDefault();
}
