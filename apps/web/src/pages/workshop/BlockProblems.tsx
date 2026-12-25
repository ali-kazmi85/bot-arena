import { useId, useRef } from 'react';
import type { BlockProblem } from '../../blocks/index.ts';
import styles from './BlockProblems.module.css';
import { useWholeRows } from './useWholeRows.ts';

interface Props {
  problems: BlockProblem[];
  onShow: (problem: BlockProblem) => void;
  /** Deletes the loose blocks of a problem. */
  onDelete: (problem: BlockProblem) => void;
}

/** What is wrong with the blocks, and what can be done about it. */
export function BlockProblems({ problems, onShow, onDelete }: Props) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const { list, more, count } = useWholeRows();
  return (
    <section className={styles.problems} aria-labelledby={id}>
      <h2 id={id} ref={heading} tabIndex={-1}>
        <span role="status">
          {problems.length === 1 ? '1 problem to fix' : `${problems.length} problems to fix`}
        </span>
      </h2>
      <ul ref={list} onScroll={count}>
        {problems.map((problem, index) => (
          <li key={index}>
            <span className={styles.mark} aria-hidden="true">
              !
            </span>
            <div>
              <p id={`${id}-${index}`}>{problem.message}</p>
              <div className={styles.buttons}>
                <button
                  type="button"
                  aria-describedby={`${id}-${index}`}
                  onClick={() => {
                    onShow(problem);
                  }}
                >
                  Show block
                </button>
                {problem.loose > 0 && (
                  <button
                    type="button"
                    aria-describedby={`${id}-${index}`}
                    onClick={({ detail }) => {
                      // By the second click of a double click, the next problem's button is here.
                      if (detail > 1) return;
                      // This button goes away. Not on the next one, for a held Enter.
                      heading.current?.focus();
                      onDelete(problem);
                    }}
                  >
                    {problem.loose === 1 ? 'Delete block' : `Delete ${problem.loose} blocks`}
                  </button>
                )}
              </div>
            </div>
          </li>
        ))}
      </ul>
      {/* A screen reader has the whole list anyway. */}
      <p className={styles.more} ref={more} aria-hidden="true" />
    </section>
  );
}
