import type { Rival } from '@bot-arena/script/rivals';
import { BotIcon } from '../../bots/BotIcon.tsx';
import type { RivalStatus } from '../../practice/rivalProgress.ts';
import { Button } from '../../ui/Button.tsx';
import styles from './RivalsPage.module.css';
import { targetText } from './words.ts';

const STATUSES: Record<RivalStatus, { word: string; shape: string }> = {
  locked: { word: 'Locked', shape: 'M4 9h12v9H4zM6.5 9V6a3.5 3.5 0 0 1 7 0v3' },
  open: { word: 'Open', shape: 'M4 9h12v9H4zM6.5 9V6a3.5 3.5 0 0 1 6.5-1.8' },
  beaten: { word: 'Beaten', shape: 'M1.5 10.5l6 6L18.5 3' },
};

interface Props {
  rival: Rival;
  status: RivalStatus;
  /** Its place on the ladder, from 1. */
  place: number;
  /** The name of the rival that unlocks it. */
  before: string | undefined;
  /** What this script needs besides the hint. */
  extra: string | null;
  isDisabled: boolean;
  /** The ID of the element that says why the script can't run. */
  problemId: string;
  onChallenge: () => void;
}

/** One rival: who it is, what it takes to beat it, and whether the player may try. */
export function RivalCard(props: Props) {
  const { rival, status, place, before, extra, isDisabled, problemId, onChallenge } = props;
  const { id, name, description, hint, target } = rival;
  const { word, shape } = STATUSES[status];
  return (
    <li className={`${styles.card} ${styles[status]}`}>
      <div className={styles.who}>
        <BotIcon bot={id} isOpponent />
        <h2>
          <span className={styles.place}>{place}.</span> {name}
        </h2>
        <p className={styles.status}>
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d={shape} />
          </svg>
          {word}
        </p>
      </div>
      <p>{description}</p>
      <p className={styles.hint}>
        <strong>Hint:</strong> {hint}
        {status !== 'locked' && extra !== null && ` ${extra}`}
      </p>
      <p className={styles.target}>{targetText(target)}</p>
      {status === 'locked' ? (
        <p className={styles.lock}>Beat {before} to unlock.</p>
      ) : (
        <Button
          variant={status === 'open' ? 'main' : 'secondary'}
          // A disabled button would lose the focus, and couldn't be asked why.
          aria-disabled={isDisabled}
          aria-describedby={problemId}
          onClick={({ detail }) => {
            // By the second click of a double click on “Rivals”, this button can be there.
            if (detail < 2) onChallenge();
          }}
        >
          Challenge {name}
          {status === 'beaten' && ' again'}
        </Button>
      )}
    </li>
  );
}
