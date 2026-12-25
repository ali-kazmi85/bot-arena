import type { Series, Version } from '@bot-arena/contracts';
import { useRef, useState } from 'react';
import { accountStore } from '../../account/useAccount.ts';
import type { Ask, Refusal } from '../../ranked/api.ts';
import type { VersionWatch } from '../../ranked/versionWatch.ts';
import { countSeries, countText, waitText } from '../../ranked/words.ts';
import { Button } from '../../ui/Button.tsx';
import { ScriptName } from '../workshop/ScriptName.tsx';
import { ImproveButton } from './ImproveButton.tsx';
import styles from './Results.module.css';
import { SeriesTable } from './SeriesTable.tsx';

function messageFor({ error, retryAfter }: Refusal<'retryRanking'>): string {
  if (error === 'rate-limited') {
    return `That was too many tries in a short time. Wait ${waitText(retryAfter)}, then try again.`;
  }
  if (error === 'not-retryable') return 'This ranking can’t be continued any more.';
  return 'The server can’t be reached, so the ranking didn’t go on. Check your connection, then try again.';
}

interface Props {
  version: Version;
  /** Those that were finished, which count. */
  series: Series[];
  watch: VersionWatch;
  /** Only for the player whose version it is. */
  ask: Ask;
}

/** A ranking that the server gave up on. The player can have it continued, if it's their latest. */
export function Failed({ version, series, watch, ask }: Props) {
  const { id, number, active, botName } = version;
  const [message, setMessage] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const busy = useRef(false);

  const retry = async () => {
    if (busy.current) return;
    busy.current = true;
    setIsBusy(true);
    setMessage('');
    const answer = await ask('retryRanking', { id });
    busy.current = false;
    setIsBusy(false);
    if (!answer.refusal) {
      watch.take(answer.value);
      return;
    }
    const { error } = answer.refusal;
    if (error === 'signed-out') void accountStore.lookAgain();
    setMessage(messageFor(answer.refusal));
    // It may be going on already, after another tab's try or one whose answer got lost.
    watch.refresh();
  };

  return (
    <>
      <h1>
        The ranking of <ScriptName name={botName} /> stopped
      </h1>
      <p className={styles.summary}>
        Something went wrong on the server, not in your script.{' '}
        {active
          ? `Version ${number} is safe. Trying again goes on from where it stopped, and doesn’t count as another submission.`
          : `You’ve submitted a newer version since, so version ${number} can’t go on.`}
      </p>
      <div className={styles.actions}>
        {active && (
          <Button variant="main" aria-disabled={isBusy} onClick={() => void retry()}>
            {isBusy ? 'Trying again…' : 'Try again'}
          </Button>
        )}
        <ImproveButton version={version} variant={active ? 'text' : 'main'} />
      </div>
      <p className={styles.problem} role="alert">
        {message}
      </p>
      {series.length > 0 && (
        <SeriesTable title="Matches so far" series={series}>
          <p>{countText(countSeries(series))}.</p>
          <p>These are finished, so they already count for your rating.</p>
        </SeriesTable>
      )}
    </>
  );
}
