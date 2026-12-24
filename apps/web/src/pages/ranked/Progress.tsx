import { MATCHES_PER_SERIES, type Version } from '@bot-arena/contracts';
import { progressText } from '../../ranked/words.ts';
import { ScriptName } from '../workshop/ScriptName.tsx';
import styles from './Results.module.css';
import { SeriesTable } from './SeriesTable.tsx';

interface Props {
  version: Version;
  ranking: Extract<Version['ranking'], { status: 'ranking' }>;
  /** Whether it has stood still for a while. The server goes on with it by itself. */
  isSlow: boolean;
}

export function Progress({ version, ranking, isSlow }: Props) {
  const { matchesPlayed, matchesTotal, series } = ranking;
  const text = progressText(matchesPlayed, matchesTotal);
  const opponents = (matchesTotal ?? 0) / MATCHES_PER_SERIES;
  return (
    <>
      <h1>
        Ranking <ScriptName name={version.botName} />
      </h1>
      <p className={styles.summary}>
        {matchesTotal === null
          ? `Version ${version.number} is locked, and its opponents are being chosen.`
          : `Version ${version.number} is playing ${opponents} ${opponents === 1 ? 'opponent' : 'opponents'}, in series of ${MATCHES_PER_SERIES} matches.`}
      </p>
      <div
        className={styles.bar}
        role="progressbar"
        aria-label="Matches played"
        aria-valuemin={0}
        aria-valuemax={matchesTotal ?? undefined}
        aria-valuenow={matchesTotal === null ? undefined : matchesPlayed}
        aria-valuetext={text}
      >
        <div style={{ width: `${(matchesPlayed / (matchesTotal ?? 1)) * 100}%` }} />
      </div>
      <p>{text}</p>
      <p className={styles.note} role="status">
        {isSlow && 'This is taking a little longer than usual. It goes on by itself. '}
      </p>
      <p className={styles.note}>
        You can leave this page. The results will be at this address, on any device where you’re
        signed in.
      </p>
      {series.length > 0 && <SeriesTable title="Matches so far" series={series} />}
    </>
  );
}
