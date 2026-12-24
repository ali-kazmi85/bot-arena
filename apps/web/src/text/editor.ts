import type { Point, Problem } from '@bot-arena/script';
import {
  history,
  historyField,
  historyKeymap,
  isolateHistory,
  standardKeymap,
} from '@codemirror/commands';
import { EditorState } from '@codemirror/state';
import {
  EditorView,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  placeholder,
} from '@codemirror/view';
import { indentation } from './indentation.ts';
import { marks } from './marks.ts';
import './text.css';
import { offsetOf, readScript, scriptIn, type ReadScript } from './script.ts';

interface Listeners {
  /** Called at once, and then after every change. */
  onView: (script: ReadScript) => void;
  /** Called with the whole text on every change, but not for opening it. */
  onChange: (text: string) => void;
}

/** What an editor leaves for the next one of the same script, to go on undoing. */
export interface TextHistory {
  /** What the script said. With any other text, the steps wouldn't fit. */
  text: string;
  /** CodeMirror's own state, with the steps and the cursor. */
  state: unknown;
}
const steps = { history: historyField };

/** Room to keep between a problem and the sides of the editor when scrolling to it. */
const MARGIN = 40;

/** The text editor in an element of the page, without anything around it. */
export class TextEditor {
  private readonly view: EditorView;

  constructor(
    parent: Element,
    text: string,
    { onView, onChange }: Listeners,
    earlier?: TextHistory,
  ) {
    const extensions = [
      readScript(text),
      marks,
      lineNumbers(),
      history(),
      indentation,
      // Without a key for Tab, which goes on to the next control, as anywhere else.
      keymap.of([...standardKeymap, ...historyKeymap]),
      highlightSpecialChars(),
      placeholder('Type commands here to build your bot.'),
      // So that the frame around the focused editor doesn't cover the cursor's line.
      EditorView.scrollMargins.of(() => ({ top: 8, bottom: 8 })),
      EditorView.darkTheme.of(true),
      EditorView.contentAttributes.of({ 'aria-label': 'Script' }),
      EditorView.updateListener.of(({ docChanged, state }) => {
        if (!docChanged) return;
        onView(scriptIn(state));
        onChange(scriptIn(state).text);
      }),
    ];
    this.view = new EditorView({
      parent,
      state:
        earlier?.text === text
          ? EditorState.fromJSON(earlier.state, { extensions }, steps)
          : EditorState.create({ doc: text, extensions }),
    });
    onView(scriptIn(this.view.state));
  }

  /** Puts the cursor where a problem starts, or at the nearest place there is, and scrolls there. */
  show({ start }: { start: Point }): void {
    const { doc } = this.view.state;
    const { from, to } = doc.line(Math.min(start.line, doc.lines));
    const position = Math.min(from + start.column - 1, to);
    this.view.dispatch({
      selection: { anchor: position },
      effects: EditorView.scrollIntoView(position, { y: 'center', xMargin: MARGIN }),
    });
    this.view.focus();
  }

  /** Puts a problem's suggestion in the text, as one step to undo. */
  fix({ start, end, suggestion }: Problem): void {
    if (suggestion === null) return;
    const { doc } = this.view.state;
    const from = offsetOf(doc, start);
    this.view.dispatch({
      changes: { from, to: offsetOf(doc, end), insert: suggestion },
      selection: { anchor: from + suggestion.length },
      annotations: isolateHistory.of('full'),
      effects: EditorView.scrollIntoView(from, { xMargin: MARGIN }),
      userEvent: 'input.fix',
    });
    this.view.focus();
  }

  /** Removes the editor, and returns what can be undone in the next one. */
  close(): TextHistory {
    const { state } = this.view;
    this.view.destroy();
    return { text: scriptIn(state).text, state: state.toJSON(steps) };
  }
}
