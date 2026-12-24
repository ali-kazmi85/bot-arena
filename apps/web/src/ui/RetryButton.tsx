import { useState } from 'react';
import { plural } from '../ranked/words.ts';
import { Button } from './Button.tsx';
import styles from './RetryButton.module.css';

interface Props {
  variant: 'main' | 'secondary';
  isAsking: boolean;
  onRetry: () => void;
}

/** Tries again, and says that it did: the answer can be the same as before, and come at once. */
export function RetryButton({ variant, isAsking, onRetry }: Props) {
  const [tries, setTries] = useState(0);
  return (
    <>
      <Button
        variant={variant}
        aria-disabled={isAsking}
        onClick={() => {
          if (isAsking) return;
          setTries(tries + 1);
          onRetry();
        }}
      >
        {isAsking ? 'Trying again…' : 'Try again'}
      </Button>
      <span role="status" className={styles.tries}>
        {tries > 0 && !isAsking && `Tried again ${plural(tries, 'time')}, without success.`}
      </span>
    </>
  );
}
