import { MATCHES_PER_SERIES, type Version } from '@bot-arena/contracts';
import { useRef, type ReactNode } from 'react';
import {
  changedElsewhere,
  countSoFar,
  fewOpponents,
  headline,
  longestSummary,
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
import { useFollow } from './useFollow.ts';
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
  const { shown, total, isDone, wasHidden, showAll } = reveal;
  const isHidden = !isDone;
  const { target, button } = useFocusAfter<HTMLHeadingElement>(isHidden);
  const list = useRef<HTMLDivElement>(null);
  useFollow(list, isHidden ? Math.floor(Math.min(shown, total - 1) / MATCHES_PER_SERIES) : null);
  /** Room for the longest texts that can come, so that nothing below them moves at the end. */
  const room = wasHidden
    ? { title: `The results of ${version.botName} 0000`, summary: longestSummary(version, total) }
    : {};
  if (isHidden) {
    // Nothing here may say anything about the matches that aren't turned over yet.
    return (
      <>
        <h1>
          <Roomy room={room.title}>
            The results of <ScriptName name={version.botName} />
          </Roomy>
        </h1>
        <p className={styles.summary}>
          <Roomy room={room.summary}>{countSoFar(series, shown, total)}</Roomy>
        </p>
        <div className={`${styles.actions} ${styles.steady}`}>
          <Button variant="main" onClick={showAll} {...button}>
            Show all
          </Button>
        </div>
        <div ref={list}>
          <SeriesTable title="Matches" series={series} shown={shown}>
            {few !== null && <p>{few}</p>}
          </SeriesTable>
        </div>
      </>
    );
  }
  return (
    <>
      <h1 ref={target} tabIndex={-1}>
        <Roomy room={room.title}>
          <ScriptName name={version.botName} /> {headline(ranking)}
        </Roomy>
      </h1>
      <p className={styles.summary}>
        <Roomy room={room.summary}>{summary(version, ranking)}</Roomy>
      </p>
      <div className={`${styles.actions} ${wasHidden ? styles.steady : ''}`}>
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
      <div ref={list}>
        <SeriesTable
          title="Matches"
          series={series}
          after={changedElsewhere(ranking) && <p>{othersPlayedToo}</p>}
        >
          {few !== null && <p>{few}</p>}
        </SeriesTable>
      </div>
    </>
  );
}

/** Text with as much room as `room` takes. That one is never seen, so it mustn't be a secret. */
const Roomy = ({ room, children }: { room: string | undefined; children: ReactNode }) => (
  <span className={styles.roomy} data-room={room}>
    <span>{children}</span>
  </span>
);
