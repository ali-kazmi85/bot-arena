import { StateField, type ChangeSet, type EditorState, type Text } from '@codemirror/state';
import { parseScript, type ParseResult, type Point } from '@bot-arena/script';

/** The script in the editor, and what the parser says about it. */
export interface ReadScript {
  /** The whole text, with the line breaks it had when it was opened. */
  text: string;
  result: ParseResult;
  /** How each line ends, since CodeMirror itself treats all line breaks as the same. */
  breaks: readonly string[];
  /** The line break that new lines get: the script's first one. */
  usual: string;
}

const LINE_BREAK = /\r\n?|\n/g;

export const scriptField = StateField.define<ReadScript>({
  create: ({ doc }) => read(doc, []),
  update: (script, { docChanged, changes, startState, newDoc }) =>
    docChanged ? read(newDoc, updateBreaks(script, startState.doc, changes), script.usual) : script,
});

/** `text` is what the editor starts with. */
export const readScript = (text: string) =>
  scriptField.init(({ doc }) => read(doc, text.match(LINE_BREAK) ?? []));

function read(doc: Text, breaks: readonly string[], usual = breaks[0] ?? '\n'): ReadScript {
  let text = '';
  let last = '';
  let index = 0;
  for (const line of doc.iterLines()) {
    text += line;
    let next = breaks[index] ?? '';
    // With nothing left between the two, they would become one line break.
    if (last === '\r' && line === '' && next === '\n') next = last;
    text += next;
    last = next;
    index += 1;
  }
  return { text, result: parseScript(text), breaks, usual };
}

function updateBreaks({ breaks, usual }: ReadScript, before: Text, changes: ChangeSet): string[] {
  const updated = [...breaks];
  let added = 0;
  changes.iterChanges((from, to, _from, _to, inserted) => {
    const first = before.lineAt(from).number - 1;
    const removed = before.lineAt(to).number - 1 - first;
    const fresh = Array.from({ length: inserted.lines - 1 }, () => usual);
    updated.splice(first + added, removed, ...fresh);
    added += fresh.length - removed;
  });
  return updated;
}

/** Where a place that the parser gave is in the editor's text. */
export const offsetOf = (doc: Text, { line, column }: Point) => doc.line(line).from + column - 1;

export const scriptIn = (state: EditorState): ReadScript => state.field(scriptField);
