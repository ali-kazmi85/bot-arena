import type { Version } from '@bot-arena/contracts';
import {
  changedElsewhere,
  fewOpponents,
  headline,
  othersPlayedToo,
  summary,
} from '../../ranked/words.ts';
import { ScriptName } from '../workshop/ScriptName.tsx';
import { ImproveButton } from './ImproveButton.tsx';
import styles from './Results.module.css';
import { SeriesTable } from './SeriesTable.tsx';

interface Props {
  version: Version;
  ranking: Extract<Version['ranking'], { status: 'ranked' }>;
}

export function Results({ version, ranking }: Props) {
  const { series } = ranking;
  const few = fewOpponents(series);
  return (
    <>
      <h1>
        <ScriptName name={version.botName} /> {headline(ranking)}
      </h1>
      <p className={styles.summary}>{summary(version, ranking)}</p>
      <div className={styles.actions}>
        {/* #35 puts “See the leaderboard” before it as the main button, and this becomes `text`. */}
        <ImproveButton version={version} variant="main" />
      </div>
      <SeriesTable title="Matches" series={series}>
        {few !== null && <p>{few}</p>}
        {changedElsewhere(ranking) && <p>{othersPlayedToo}</p>}
      </SeriesTable>
    </>
  );
}
