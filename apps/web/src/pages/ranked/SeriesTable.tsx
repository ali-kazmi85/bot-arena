import { MATCHES_PER_SERIES, type Series } from '@bot-arena/contracts';
import { useId, type ReactNode } from 'react';
import { changeText, energyNote, energyText, outcomes, ratingText } from '../../ranked/words.ts';
import { Marks } from '../../ui/Marks.tsx';
import { BuiltIn } from '../../ui/Table.tsx';
import { rankedReplayLink } from '../replays/replayLink.ts';
import styles from './SeriesTable.module.css';

interface Props {
  title: string;
  series: readonly Series[];
  /** What else there is to know about them. */
  children?: ReactNode;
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
export function SeriesTable({ title, series, children }: Props) {
  const id = useId();
  const played = series.flatMap(({ matches }) => matches);
  const note = energyNote(played.filter(({ byEnergy }) => byEnergy).length);
  return (
    <section className={styles.series} aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      <p>Select any match to watch it. W is a win, D a draw and L a loss.</p>
      {note !== null && <p>{note}</p>}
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
          {series.map(({ opponent, opponentRating, matches, points, ratingChange }) => (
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
                  marks={matches.map(({ id: match, outcome, byEnergy }, index) => ({
                    to: rankedReplayLink(match),
                    outcome,
                    name: `Match ${index + 1} against ${opponent.name}: ${outcomes[outcome].word}${byEnergy ? energyText[outcome] : ''}`,
                  }))}
                />
              </td>
              <td role="cell" className={styles.number} data-label="Points">
                {points} of {matches.length}
              </td>
              <td role="cell" className={styles.number} data-label="Your rating">
                <strong className={styles[directionOf(ratingChange)]}>
                  {changeText(ratingChange)}
                </strong>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function directionOf(change: number): 'gain' | 'drop' | 'same' {
  if (changeText(change) === '0.0') return 'same';
  return change > 0 ? 'gain' : 'drop';
}
