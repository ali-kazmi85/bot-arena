import { countOf, STARTS } from '../../practice/startTest.ts';
import type { InTest } from '../../practice/watched.ts';
import { countText } from '../../ranked/words.ts';
import { StartMarks } from './StartMarks.tsx';
import styles from './TestBar.module.css';

/** Over a match of a test: which one it is, and all ten results, to go on to another. */
export function TestBar({ id, test, index }: InTest) {
  return (
    <nav className={styles.bar} aria-label="Test of 10 starts">
      <p>
        <strong>
          Start {index + 1} of {STARTS}
        </strong>{' '}
        In all: {countText(countOf(test))}
      </p>
      <StartMarks id={id} test={test} current={index} />
    </nav>
  );
}
