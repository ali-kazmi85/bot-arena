import { useEffect } from 'react';
import type { Failure } from '../ranked/loader.ts';
import { waitText } from '../ranked/words.ts';
import { Button } from './Button.tsx';
import styles from './LoadProblem.module.css';

interface Props {
  /** What isn't there, as in “The leaderboard”. */
  name: string;
  refusal: Failure;
  isAsking: boolean;
  onRetry: () => void;
}

/** Why something didn't come from the server. */
export function problemText(name: string, { error, retryAfter }: Failure): string {
  if (error === 'rate-limited') {
    return `The server is getting too many requests right now. ${name} comes by itself in ${waitText(retryAfter)}.`;
  }
  if (error === 'no-answer') {
    return 'The server can’t be reached. Check your connection, then try again.';
  }
  return `Something went wrong on the server, so ${name.charAt(0).toLowerCase()}${name.slice(1)} can’t be shown. Try again in a moment.`;
}

/** Takes the place of a list that couldn't be loaded. It never asks again without a pause. */
export function LoadProblem({ name, refusal, isAsking, onRetry }: Props) {
  // The button that was used goes when the list comes, and the focus with it.
  useEffect(
    () => () => {
      if (document.activeElement !== document.body) return;
      document.querySelector('main')?.focus({ preventScroll: true });
    },
    [],
  );
  return (
    <div className={styles.problem}>
      <p role="alert">{problemText(name, refusal)}</p>
      {refusal.error !== 'rate-limited' && (
        <Button variant="secondary" aria-disabled={isAsking} onClick={onRetry}>
          {isAsking ? 'Trying again…' : 'Try again'}
        </Button>
      )}
    </div>
  );
}
