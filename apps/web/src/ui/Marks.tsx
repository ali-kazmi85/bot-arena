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

/** A match whose result the player hasn't seen yet. It has nothing of it, and leads nowhere. */
export interface FaceDown {
  to?: never;
  name: string;
}

interface Props {
  label: string;
  marks: readonly (Mark | FaceDown)[];
  /** The index of the mark that was turned over just now. */
  turned?: number | undefined;
  /** The index of the match that is open. */
  current?: number;
  /** Called with the index of a mark that is followed. */
  onFollow?: (index: number) => void;
}

/** How each of some matches went, as a row of letters that lead to them. */
export function Marks({ label, marks, turned, current, onFollow }: Props) {
  return (
    <ol className={styles.marks} aria-label={label}>
      {marks.map((mark, index) => (
        <li key={mark.to ?? `face-down ${index}`}>
          {mark.to === undefined ? (
            <span className={styles.faceDown} role="img" aria-label={mark.name} />
          ) : (
            <Link
              to={mark.to}
              aria-label={mark.name}
              aria-current={index === current ? 'page' : undefined}
              className={`${styles[mark.outcome]} ${index === turned ? styles.turned : ''}`}
              onClick={() => onFollow?.(index)}
            >
              {outcomes[mark.outcome].letter}
            </Link>
          )}
        </li>
      ))}
    </ol>
  );
}
