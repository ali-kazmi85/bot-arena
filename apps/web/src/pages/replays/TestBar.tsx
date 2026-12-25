import { Link } from 'react-router';
import { countShown, rivalOf } from '../../practice/challenge.ts';
import { countOf, STARTS } from '../../practice/startTest.ts';
import type { InSet } from '../../practice/watched.ts';
import { countText } from '../../ranked/words.ts';
import { rivalsLink } from '../rivals/rivalsLink.ts';
import { StartMarks } from './StartMarks.tsx';
import styles from './TestBar.module.css';

/** Over a match of a test or a challenge: which one it is, and the results, to go on to another. */
export function TestBar(inSet: InSet) {
  const { id, index, kind, test } = inSet;
  const isChallenge = kind === 'challenge';
  const label = isChallenge ? `Challenge against ${rivalOf(test).name}` : 'Test of 10 starts';
  return (
    <nav className={styles.bar} aria-label={label}>
      <p>
        <strong>
          Start {index + 1} of {STARTS}
        </strong>{' '}
        {isChallenge ? (
          <>
            {test.shown < STARTS ? 'So far' : 'In all'}: {countText(countShown(test))}.{' '}
            <Link to={rivalsLink(test.script.id)}>Back to the rivals</Link>
          </>
        ) : (
          <>In all: {countText(countOf(test))}</>
        )}
      </p>
      <StartMarks
        {...{ id, test }}
        current={index}
        {...(isChallenge && { shown: test.shown, label: 'Matches of the challenge' })}
      />
    </nav>
  );
}
