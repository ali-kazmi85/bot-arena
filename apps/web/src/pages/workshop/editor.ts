/**
 * What an editor in the workshop's slot is given. `Value` is a `Program` for blocks (#18) and the
 * player's text for text (#19).
 */
export interface EditorProps<Value> {
  /**
   * What to open. Read it once: it doesn't change while the editor is on the page. If another tab
   * changes the script, the workshop puts a new editor in place of this one.
   */
  initial: Value;
  /**
   * Call it with the whole script after every change, and it's saved at once. A program has to be
   * one that `programSchema` accepts, while text can have errors. An editor that waits before it
   * calls this has to call it before it's taken off the page.
   */
  onChange: (value: Value) => void;
}
