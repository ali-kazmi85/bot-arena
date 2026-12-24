import type { Version } from '@bot-arena/contracts';
import {
  changedElsewhere,
  fewOpponents,
  headline,
  othersPlayedToo,
  summary,
} from '../../ranked/words.ts';
import { ButtonLink } from '../../ui/ButtonLink.tsx';
import { leaderboardLink, pageOf } from '../leaderboard/leaderboardLink.ts';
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
        {/* Where the player's place is, unless a newer version has moved it since. */}
        <ButtonLink
          variant="main"
          to={leaderboardLink(version.active ? pageOf(ranking.rank) : undefined)}
        >
          See the leaderboard
        </ButtonLink>
        <ImproveButton version={version} variant="text" />
      </div>
      <SeriesTable title="Matches" series={series}>
        {few !== null && <p>{few}</p>}
        {changedElsewhere(ranking) && <p>{othersPlayedToo}</p>}
      </SeriesTable>
    </>
  );
}
