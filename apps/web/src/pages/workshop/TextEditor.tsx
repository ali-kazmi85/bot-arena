import { MAX_NODES } from '@bot-arena/contracts';
import { MAX_PROBLEMS, MAX_TEXT_BYTES, type ParseResult, type Problem } from '@bot-arena/script';
import { useEffect, useEffectEvent, useId, useRef, useState } from 'react';
import { TextEditor as Editor, type TextHistory } from '../../text/editor.ts';
import { Button } from '../../ui/Button.tsx';
import type { EditorProps } from './editor.ts';
import { ProblemMark } from './ProblemMark.tsx';
import styles from './TextEditor.module.css';

/** What can be undone in each script that was open, by its ID, until the page is closed. */
const histories = new Map<string, TextHistory>();

/** The script's text and what is wrong with it. CodeMirror comes with it, so load it lazily. */
export default function TextEditor({
  id: scriptId,
  initial,
  start,
  onChange,
}: EditorProps<string>) {
  const container = useRef<HTMLDivElement>(null);
  const editor = useRef<Editor>(null);
  const [result, setResult] = useState<ParseResult | null>(null);
  const id = useId();

  const open = useEffectEvent((element: HTMLElement) => {
    const onView = (script: { result: ParseResult }) => {
      setResult(script.result);
    };
    const opened = new Editor(element, initial, { onView, onChange }, histories.get(scriptId));
    if (start) opened.show({ start });
    return opened;
  });
  useEffect(() => {
    if (!container.current) return;
    const opened = open(container.current);
    editor.current = opened;
    return () => {
      histories.set(scriptId, opened.close());
    };
  }, [scriptId]);

  const { errors = [], warnings = [], nodes = 0, bytes = 0 } = result ?? {};
  const problems = [
    ...errors.map((problem) => ({ problem, severity: 'error' as const })),
    ...warnings.map((problem) => ({ problem, severity: 'warning' as const })),
  ];
  const isOver = (nodes ?? 0) > MAX_NODES || bytes > MAX_TEXT_BYTES;
  return (
    <div className={styles.editor}>
      <div className={styles.code} ref={container} />
      <section className={styles.problems} aria-labelledby={`${id}-heading`}>
        <div className={styles.summary}>
          <h2 id={`${id}-heading`}>
            <span role="status">{summaryOf(errors, warnings)}</span>
          </h2>
          <p className={isOver ? styles.over : undefined}>
            {nodes !== null && `${nodes} of ${MAX_NODES} nodes, `}
            {kilobytes(bytes)} of {MAX_TEXT_BYTES / 1024} KB
          </p>
        </div>
        {problems.length > 0 && (
          <ul>
            {problems.map(({ problem, severity }, index) => (
              <li key={index}>
                <ProblemMark severity={severity} />
                <button
                  type="button"
                  className={styles.place}
                  aria-describedby={`${id}-${index}`}
                  onClick={() => editor.current?.show(problem)}
                >
                  Line {problem.start.line}, column {problem.start.column}
                </button>
                <p id={`${id}-${index}`}>
                  <strong className={styles[severity]}>
                    {severity === 'error' ? 'Error' : 'Warning'}
                  </strong>{' '}
                  {problem.message}
                </p>
                {problem.suggestion !== null && (
                  <Button
                    variant="secondary"
                    aria-describedby={`${id}-${index}`}
                    onClick={({ detail }) => {
                      // The next problem's button may be here by the second click of a double click.
                      if (detail < 2) editor.current?.fix(problem);
                    }}
                  >
                    Change to {problem.suggestion}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function summaryOf(errors: Problem[], warnings: Problem[]): string {
  const parts = [
    { problems: errors, name: 'error' },
    { problems: warnings, name: 'warning' },
  ]
    .filter(({ problems }) => problems.length > 0)
    .map(({ problems: { length }, name }) => {
      // The parser stops listing them there.
      const count = length < MAX_PROBLEMS ? `${length}` : `${length} or more`;
      return `${count} ${name}${length === 1 ? '' : 's'}`;
    });
  return parts.length > 0 ? parts.join(', ') : 'No problems';
}

/** Rounded up over the limit, so that it never looks like a text that fits. */
function kilobytes(bytes: number): string {
  const round = bytes > MAX_TEXT_BYTES ? Math.ceil : Math.round;
  return (round((bytes / 1024) * 10) / 10).toFixed(1);
}
