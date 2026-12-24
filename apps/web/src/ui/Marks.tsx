import type { Outcome } from '@bot-arena/contracts';
import { Link } from 'react-router';
import { outcomes } from '../ranked/words.ts';
import styles from './Marks.module.css';

export interface Mark {
  /** Where the match can be watched. */
  to: string;
  outcome: Outcome;
  /** Which match it is and how it went, for someone who can't see where the mark is. */
  name: string;
}

interface Props {
  label: string;
  marks: readonly Mark[];
  /** The index of the match that is open. */
  current?: number;
  /** Called with the index of a mark that is followed. */
  onFollow?: (index: number) => void;
}

/** How each of some matches went, as a row of letters that lead to them. */
export function Marks({ label, marks, current, onFollow }: Props) {
  return (
    <ol className={styles.marks} aria-label={label}>
      {marks.map(({ to, outcome, name }, index) => (
        <li key={to}>
          <Link
            to={to}
            aria-label={name}
            aria-current={index === current ? 'page' : undefined}
            className={styles[outcome]}
            onClick={() => onFollow?.(index)}
          >
            {outcomes[outcome].letter}
          </Link>
        </li>
      ))}
    </ol>
  );
}
