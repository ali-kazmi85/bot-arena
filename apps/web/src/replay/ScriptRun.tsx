import { memo, useLayoutEffect, useRef } from 'react';
import type { ShownScript } from './matchScript.ts';
import type { RanLines } from './ranLines.ts';
import styles from './ScriptRun.module.css';

interface LineProps {
  text: string;
  /** What to color as the action that was taken. */
  action: 'line' | 'words' | null;
  /** Where the words of the node are that the script stopped at, if it's on this line. */
  from?: number | undefined;
  to?: number | undefined;
  returned: string | undefined;
}

/** Most lines stay the same from turn to turn, and a script can have thousands. */
const Line = memo(function Line({ text, action, from = text.length, to, returned }: LineProps) {
  const Words = action === null ? 'span' : 'mark';
  return (
    <span className={action === 'line' ? styles.action : undefined}>
      <span>
        {text.slice(0, from)}
        {from < text.length && <Words data-part="stopped">{text.slice(from, to)}</Words>}
        {to !== undefined && text.slice(to)}
      </span>
      {returned !== undefined && (
        <span className={styles.returned} data-part="returned">
          {returned}
        </span>
      )}
      {'\n'}
    </span>
  );
});

/** Room beside the words, if the box has to scroll sideways to show them. */
const MARGIN = 60;

/** Room for one more line below the words. What led to them is mostly above. */
const LINE_BELOW = 30;

/** Scrolls the box, and nothing around it, so that the words where the script stopped are in view. */
function reveal(box: HTMLElement) {
  const words = box.querySelector('[data-part=stopped]')?.getBoundingClientRect();
  if (!words) return;
  const area = box.getBoundingClientRect();
  if (words.top < area.top || words.bottom > area.bottom) {
    box.scrollTop += words.bottom - area.bottom + LINE_BELOW;
  }
  const left = words.left - area.left + box.scrollLeft;
  // Back to the start of the lines wherever that shows the words too.
  box.scrollLeft = left + 2 * MARGIN > box.clientWidth ? left - MARGIN : 0;
}

interface Props {
  script: ShownScript;
  ran: RanLines;
  labelledBy: string;
}

/** A script as it was in the match, with what one turn of it did. */
export function ScriptRun({ script: { lines }, ran, labelledBy }: Props) {
  const box = useRef<HTMLPreElement>(null);
  const { last, isAlone, returned } = ran;
  useLayoutEffect(() => {
    if (box.current) reveal(box.current);
  }, [ran]);

  return (
    // It takes focus so that the arrow keys can scroll it.
    <pre className={styles.script} ref={box} tabIndex={0} aria-labelledby={labelledBy}>
      {lines.length === 1 && lines[0] === ''
        ? 'This script is empty.'
        : lines.map((text, index) => {
            const line = index + 1;
            const { start, end } = last?.place ?? {};
            const isLast = line === start?.line;
            const shared = isAlone ? 'line' : 'words';
            return (
              <Line
                key={line}
                text={text}
                action={isLast && last?.isAction ? shared : null}
                from={isLast ? start.column - 1 : undefined}
                to={isLast && end?.line === line ? end.column - 1 : undefined}
                returned={returned.get(line)}
              />
            );
          })}
    </pre>
  );
}
