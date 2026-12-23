import { getIndentUnit, indentService, indentString } from '@codemirror/language';
import { countColumn, type EditorState, type Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

/** The column to start at after `line`: one step further in if it ends with a “{”. */
function columnAfter(line: string, state: EditorState): number {
  const step = /^[^#]*\{\s*$/.test(line) ? getIndentUnit(state) : 0;
  return countColumn(line, state.tabSize, line.search(/\S|$/)) + step;
}

const oneStepLess = (column: number, state: EditorState) =>
  Math.max(0, column - getIndentUnit(state));

/** Lays the script out as it's typed, since the Tab key leaves the editor. */
export const indentation: Extension = [
  indentService.of((context, position) => {
    const { state } = context;
    const column = columnAfter(context.lineAt(position, -1).text, state);
    return /^\s*\}/.test(context.textAfterPos(position)) ? oneStepLess(column, state) : column;
  }),
  // A “}” at the start of a line goes one step back, unless the player has moved the line already.
  EditorView.inputHandler.of((view, from, to, text) => {
    const { state } = view;
    const line = state.doc.lineAt(from);
    const space = line.text.slice(0, from - line.from);
    if (text !== '}' || line.number === 1 || /\S/.test(space)) return false;
    const column = columnAfter(state.doc.line(line.number - 1).text, state);
    if (countColumn(space, state.tabSize) !== column) return false;
    const insert = `${indentString(state, oneStepLess(column, state))}}`;
    view.dispatch({
      changes: { from: line.from, to, insert },
      selection: { anchor: line.from + insert.length },
      scrollIntoView: true,
      userEvent: 'input.type',
    });
    return true;
  }),
];
