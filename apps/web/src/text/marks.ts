import {
  findClusterBreak,
  RangeSet,
  type EditorState,
  type Extension,
  type Range,
  type Text,
} from '@codemirror/state';
import { Decoration, EditorView, gutterLineClass, GutterMarker } from '@codemirror/view';
import type { Problem, Word } from '@bot-arena/script';
import { offsetOf, scriptIn } from './script.ts';

type Severity = 'error' | 'warning';

const severities = ['error', 'warning'] as const;

const wordMarks = {
  action: Decoration.mark({ class: 'action' }),
  sensor: Decoration.mark({ class: 'sensor' }),
  logic: Decoration.mark({ class: 'logic' }),
  comment: Decoration.mark({ class: 'comment' }),
} satisfies Record<Word['kind'], Decoration>;

const problemMarks = {
  error: Decoration.mark({ class: 'error' }),
  warning: Decoration.mark({ class: 'warning' }),
};

const lineMarks = {
  error: Decoration.line({ class: 'errorLine' }),
  warning: Decoration.line({ class: 'warningLine' }),
};

class NumberMark extends GutterMarker {
  override elementClass: string;

  constructor(elementClass: string) {
    super();
    this.elementClass = elementClass;
  }
}

const numberMarks = { error: new NumberMark('errorLine'), warning: new NumberMark('warningLine') };

/** What to underline. Where something is missing, that is the last character before it. */
function underlined(doc: Text, problem: Problem) {
  const line = doc.line(problem.start.line);
  const [from, to] = [offsetOf(doc, problem.start), offsetOf(doc, problem.end)];
  if (from < to) return { from, to };
  return { from: line.from + findClusterBreak(line.text, from - line.from, false), to };
}

/** Each line with a problem. An error counts for more than a warning. */
function severityOfLines(state: EditorState): Map<number, Severity> {
  const { errors, warnings } = scriptIn(state).result;
  const lines = (problems: Problem[], severity: Severity) =>
    problems.map(({ start }) => [start.line, severity] as const);
  return new Map([...lines(warnings, 'warning'), ...lines(errors, 'error')]);
}

function textMarks(state: EditorState) {
  const { doc } = state;
  const { result } = scriptIn(state);
  const marks: Range<Decoration>[] = [];
  for (const { start, end, kind } of result.words) {
    marks.push(wordMarks[kind].range(offsetOf(doc, start), offsetOf(doc, end)));
  }
  for (const severity of severities) {
    for (const problem of result[`${severity}s`]) {
      const { from, to } = underlined(doc, problem);
      if (from < to) marks.push(problemMarks[severity].range(from, to));
    }
  }
  for (const [line, severity] of severityOfLines(state)) {
    marks.push(lineMarks[severity].range(doc.line(line).from));
  }
  return Decoration.set(marks, true);
}

const gutterMarks = (state: EditorState) =>
  RangeSet.of(
    [...severityOfLines(state)].map(([line, severity]) =>
      numberMarks[severity].range(state.doc.line(line).from),
    ),
    true,
  );

/** Colors the words and marks the problems, as the parser found them. */
export const marks: Extension = [
  EditorView.decorations.compute(['doc'], textMarks),
  gutterLineClass.compute(['doc'], gutterMarks),
];
