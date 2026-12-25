import { MATCHES_PER_SERIES, type Series } from '@bot-arena/contracts';
import { useId, type ReactNode } from 'react';
import { changeText, energyNote, energyText, outcomes, ratingText } from '../../ranked/words.ts';
import { Marks } from '../../ui/Marks.tsx';
import { BuiltIn, Spoken } from '../../ui/Table.tsx';
import { rankedReplayLink } from '../replays/replayLink.ts';
import styles from './SeriesTable.module.css';

interface Props {
  title: string;
  series: readonly Series[];
  /** How many matches the player may see, if not all. The ratings come after the last one. */
  shown?: number | undefined;
  /** What else there is to know about them. */
  children?: ReactNode;
  /** The same for what is only known at the end. It's below, so that the table doesn't move. */
  after?: ReactNode;
}

const columns = [
  { name: 'Opponent' },
  { name: 'Their rating', isNumber: true },
  { name: `${MATCHES_PER_SERIES} matches` },
  { name: 'Points', isNumber: true },
  { name: 'Your rating', isNumber: true },
];

/**
 * Every finished series, from the player's side. The roles are there because a phone shows each row
 * as a block, and a browser may then no longer take it for a table.
 */
export function SeriesTable({ title, series, shown, children, after }: Props) {
  const id = useId();
  const played = series.flatMap(({ matches }) => matches);
  const isHidden = shown !== undefined;
  const note = isHidden ? null : energyNote(played.filter(({ byEnergy }) => byEnergy).length);
  return (
    <section className={styles.series} aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      <p>Select any match to watch it. W is a win, D a draw and L a loss.</p>
      {children}
      <table role="table" aria-labelledby={id}>
        <thead role="rowgroup">
          <tr role="row">
            {columns.map(({ name, isNumber }) => (
              <th
                key={name}
                role="columnheader"
                scope="col"
                className={isNumber ? styles.number : undefined}
              >
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {series.map(({ opponent, opponentRating, matches, points, ratingChange }, row) => {
            const before = series.slice(0, row).flatMap((other) => other.matches).length;
            const known = (shown ?? played.length) - before;
            return (
              <tr key={opponent.id} role="row">
                <th role="rowheader" scope="row" className={styles.opponent}>
                  {opponent.name}
                  {opponent.builtIn && <BuiltIn />}
                </th>
                <td role="cell" className={styles.number} data-label="Their rating">
                  {ratingText(opponentRating)}
                </td>
                <td role="cell" className={styles.matches}>
                  <Marks
                    label={`Matches against ${opponent.name}`}
                    marks={matches.map(({ id: match, outcome, byEnergy }, index) => {
                      const name = `Match ${index + 1} against ${opponent.name}`;
                      if (index >= known) return { name: `${name}: not turned over yet` };
                      const result = `${outcomes[outcome].word}${byEnergy ? energyText[outcome] : ''}`;
                      return { to: rankedReplayLink(match), outcome, name: `${name}: ${result}` };
                    })}
                    turned={isHidden ? known - 1 : undefined}
                  />
                </td>
                <td role="cell" className={styles.number} data-label="Points">
                  {known >= matches.length ? `${points} of ${matches.length}` : <NotYet />}
                </td>
                <td role="cell" className={styles.number} data-label="Your rating">
                  {isHidden ? (
                    <NotYet />
                  ) : (
                    <strong className={styles[directionOf(ratingChange)]}>
                      {changeText(ratingChange)}
                    </strong>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {note !== null && <p>{note}</p>}
      {after}
    </section>
  );
}

/** In place of a number that would tell how the matches ended. */
const NotYet = () => (
  <>
    <span aria-hidden="true">–</span>
    <Spoken>Not known yet</Spoken>
  </>
);

function directionOf(change: number): 'gain' | 'drop' | 'same' {
  if (changeText(change) === '0.0') return 'same';
  return change > 0 ? 'gain' : 'drop';
}
