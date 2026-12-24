import type { EditRequest } from './workshopLink.ts';

/**
 * What an editor in the workshop's slot is given. `Value` is a `BlockContent` for blocks and the
 * player's text for text. `programToRun` tells whether what it passed on can run.
 */
export interface EditorProps<Value> {
  /** The script's ID, for going on with what could be undone when it was last open. */
  id: string;
  /**
   * What to open. Read it once: it doesn't change while the editor is on the page. If another tab
   * changes the script, the workshop puts a new editor in place of this one.
   */
  initial: Value;
  /** Where to put the player at first, if they came to edit one line. Read it once too. */
  start?: EditRequest | undefined;
  /**
   * Call it with the whole script on every change, and it's saved at once. Never wait to call it:
   * a closed tab gives no second chance, so the last edits would be lost. Only the player's own
   * changes count, so opening a script doesn't call it. The program of a block script has to be one
   * that `programSchema` accepts, with a draft beside it for the rest. Text can have errors.
   */
  onChange: (value: Value) => void;
}
