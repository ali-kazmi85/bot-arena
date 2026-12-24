import type { Me } from '@bot-arena/contracts';
import { useEffect, useRef, useState } from 'react';
import { accountStore } from '../../account/useAccount.ts';
import { ask } from '../../ranked/api.ts';
import { askAs } from '../../ranked/askAs.ts';
import { browserClock } from '../../ranked/clock.ts';
import type { Failure } from '../../ranked/loader.ts';
import { askedPause } from '../../ranked/pauses.ts';
import { waitText } from '../../ranked/words.ts';
import { Button } from '../../ui/Button.tsx';
import { findPlace } from './findPlace.ts';
import styles from './LeaderboardPage.module.css';

interface Props {
  playerId: string;
  version: NonNullable<Me['activeVersion']>;
  onFound: (rank: number) => void;
  /** Whether the last search led to this page, but the player isn't on it any more. */
  hasMoved: boolean;
}

/** The server asked this tab not to be asked before this time. */
let notBefore = -Infinity;

const moved = 'Your place changed just now, while the page was loading. Look for it once more.';
const missing = 'You weren’t found on the leaderboard. Try again in a moment.';
const lost =
  'Your place couldn’t be found. It has changed a lot since your bot was ranked. Look for your name on the pages.';

function messageFor({ error, retryAfter }: Failure): string {
  if (error === 'rate-limited') {
    return `The server is getting too many requests right now. Wait ${waitText(retryAfter)}, then try again.`;
  }
  return 'Your place couldn’t be looked up, because the server didn’t answer. Try again in a moment.';
}

/** Leads a signed-in player to their own row, if it's on another page. */
export function FindPlace({ playerId, version, onFound, hasMoved }: Props) {
  const [askForPlayer] = useState(() =>
    askAs(ask, accountStore.hold(), () => void accountStore.look()),
  );
  const [message, setMessage] = useState('');
  const [isLooking, setIsLooking] = useState(false);
  const stopWaiting = useRef<() => void>(undefined);
  const looking = useRef<AbortController>(undefined);
  useEffect(
    () => () => {
      looking.current?.abort();
      stopWaiting.current?.();
    },
    [],
  );

  const look = async () => {
    const asking = new AbortController();
    looking.current = asking;
    const { signal } = asking;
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
      const { error, retryAfter } = result.refusal;
      if (error === 'rate-limited') notBefore = browserClock.now() + askedPause(retryAfter);
      setMessage(messageFor(result.refusal));
    } else if (result.rank === null) setMessage(result.isAll ? missing : lost);
    else onFound(result.rank);
  };

  const start = () => {
    if (isLooking) return;
    setIsLooking(true);
    const pause = notBefore - browserClock.now();
    if (pause <= 0) {
      setMessage('');
      void look();
      return;
    }
    const wait = waitText(Math.ceil(pause / 1_000));
    setMessage(
      `The server is getting too many requests right now. Your place is looked up in ${wait}.`,
    );
    stopWaiting.current = browserClock.wait(pause, () => {
      setMessage('');
      void look();
    });
  };

  return (
    <>
      <Button variant="text" data-find="" aria-disabled={isLooking} onClick={start}>
        {isLooking ? 'Looking for your place…' : 'Find your place'}
      </Button>
      <p className={styles.message} role="alert">
        {message || (hasMoved && !isLooking && moved)}
      </p>
    </>
  );
}
