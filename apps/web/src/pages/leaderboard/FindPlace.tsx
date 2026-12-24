import type { Me } from '@bot-arena/contracts';
import { useEffect, useRef, useState } from 'react';
import { accountStore } from '../../account/useAccount.ts';
import { ask } from '../../ranked/api.ts';
import { askAs } from '../../ranked/askAs.ts';
import type { Failure } from '../../ranked/loader.ts';
import { waitText } from '../../ranked/words.ts';
import { Button } from '../../ui/Button.tsx';
import { findPlace } from './findPlace.ts';
import styles from './LeaderboardPage.module.css';

interface Props {
  playerId: string;
  version: NonNullable<Me['activeVersion']>;
  onFound: (rank: number) => void;
}

const lost =
  'Your place couldn’t be found. It has changed a lot since your bot was ranked. Look for your name on the pages.';

function messageFor({ error, retryAfter }: Failure): string {
  if (error === 'rate-limited') {
    return `The server is getting too many requests right now. Wait ${waitText(retryAfter)}, then try again.`;
  }
  return 'Your place couldn’t be looked up, because the server didn’t answer. Try again in a moment.';
}

/** Leads a signed-in player to their own row, if it's on another page. */
export function FindPlace({ playerId, version, onFound }: Props) {
  const [askForPlayer] = useState(() =>
    askAs(ask, accountStore.hold(), () => void accountStore.look()),
  );
  const [message, setMessage] = useState('');
  const [isLooking, setIsLooking] = useState(false);
  const looking = useRef<AbortController>(undefined);
  useEffect(
    () => () => {
      looking.current?.abort();
    },
    [],
  );

  const look = async () => {
    if (isLooking) return;
    const asking = new AbortController();
    looking.current = asking;
    const { signal } = asking;
    setMessage('');
    setIsLooking(true);
    const known = await askForPlayer('getVersion', { id: version.id, signal });
    // Without results, the first page is as good as any.
    const ranking = known.value?.ranking;
    const guess = ranking?.status === 'ranked' ? ranking.rank : 1;
    const result = known.refusal
      ? { refusal: known.refusal }
      : await findPlace(ask, { playerId, guess, signal });
    if (signal.aborted) return;
    setIsLooking(false);
    if ('refusal' in result) {
      if (result.refusal.error === 'signed-out') void accountStore.lookAgain();
      setMessage(messageFor(result.refusal));
    } else if (result.rank === null) setMessage(lost);
    else onFound(result.rank);
  };

  return (
    <>
      <Button variant="text" aria-disabled={isLooking} onClick={() => void look()}>
        {isLooking ? 'Looking for your place…' : 'Find your place'}
      </Button>
      <p className={styles.message} role="alert">
        {message}
      </p>
    </>
  );
}
