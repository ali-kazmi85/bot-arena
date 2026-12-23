/** Where Blockly's own pictures are. */
export const MEDIA = '/blockly/';

/** Keeps the pictures in memory, where the browser finds them without asking the server again. */
const pictures = new Map<string, HTMLImageElement>();

/**
 * Downloads the tick in the lists and the cursors for dragging. The browser would do that only when
 * they're first shown, and by then there may be no connection.
 */
export function fetchPictures(): void {
  for (const name of ['sprites.svg', 'handclosed.cur', 'handdelete.cur']) {
    const picture = pictures.get(name) ?? new Image();
    pictures.set(name, picture);
    // One that failed is asked for again.
    if (picture.naturalWidth === 0) picture.src = MEDIA + name;
  }
}
