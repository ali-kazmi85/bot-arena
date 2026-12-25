import type { Version } from '@bot-arena/contracts';
import {
  changedElsewhere,
  countSoFar,
  fewOpponents,
  headline,
  othersPlayedToo,
  summary,
} from '../../ranked/words.ts';
import { Button } from '../../ui/Button.tsx';
import { ButtonLink } from '../../ui/ButtonLink.tsx';
import { useFocusAfter } from '../../ui/useFocusAfter.ts';
import { leaderboardLink, pageOf } from '../leaderboard/leaderboardLink.ts';
import { ScriptName } from '../workshop/ScriptName.tsx';
import { ImproveButton } from './ImproveButton.tsx';
import styles from './Results.module.css';
import { SeriesTable } from './SeriesTable.tsx';
import type { ResultsReveal } from './useResultsReveal.ts';

interface Props {
  version: Version;
  ranking: Extract<Version['ranking'], { status: 'ranked' }>;
  reveal: ResultsReveal;
}

/** How a version did. If that's new to the player, one match at a time, with the rating last. */
export function Results({ version, ranking, reveal }: Props) {
  const { series } = ranking;
  const few = fewOpponents(series);
  const { shown, total, showAll } = reveal;
  const isHidden = shown < total;
  const { target, button } = useFocusAfter<HTMLHeadingElement>(isHidden);
  if (isHidden) {
    // Nothing here may say anything about the matches that aren't turned over yet.
    return (
      <>
        <h1>
          The results of <ScriptName name={version.botName} />
        </h1>
        <p className={styles.summary}>{countSoFar(series, shown, total)}</p>
        <div className={styles.actions}>
          <Button variant="main" onClick={showAll} {...button}>
            Show all
          </Button>
        </div>
        <SeriesTable title="Matches" series={series} shown={shown}>
          {few !== null && <p>{few}</p>}
        </SeriesTable>
      </>
    );
  }
  return (
    <>
      <h1 ref={target} tabIndex={-1}>
        <ScriptName name={version.botName} /> {headline(ranking)}
      </h1>
      <p className={styles.summary}>{summary(version, ranking)}</p>
      <div className={styles.actions}>
        {/* Where the player's place is, unless a newer version has moved it since. */}
        <ButtonLink
          variant="main"
          to={leaderboardLink(version.active ? pageOf(ranking.rank) : undefined)}
          onClick={(event) => {
            // By the second click of a double click on “Show all”, this is where that was.
            if (event.detail > 1) event.preventDefault();
          }}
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
