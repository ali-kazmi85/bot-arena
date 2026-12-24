import type { ReactNode } from 'react';
import styles from './Table.module.css';

export interface Column<Row> {
  name: string;
  /**
   * `name` is what the row is about, `number` is on the right, and `link` leads somewhere and is on
   * the right too.
   */
  kind: 'name' | 'text' | 'number' | 'link';
  cell: (row: Row) => ReactNode;
}

interface Props<Row> {
  /** The ID of its heading. */
  labelledBy: string;
  columns: readonly Column<Row>[];
  rows: readonly Row[];
  keyOf: (row: Row) => string;
  /** The row that is the player's own. */
  isOwn?: (row: Row) => boolean;
  /** Whether other rows are on their way. */
  isBusy?: boolean;
  className?: string | undefined;
}

/**
 * A list with columns, as on the leaderboard. The roles are there because a phone shows each row as a
 * block, and a browser may then no longer take it for a table.
 */
export function Table<Row>(props: Props<Row>) {
  const { labelledBy, columns, rows, keyOf, isOwn, isBusy, className = '' } = props;
  return (
    <table
      role="table"
      aria-labelledby={labelledBy}
      aria-busy={isBusy}
      className={`${styles.table} ${className}`}
    >
      <thead role="rowgroup">
        <tr role="row">
          {columns.map(({ name, kind }) => (
            <th key={name} role="columnheader" scope="col" className={styles[kind]}>
              {name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody role="rowgroup">
        {rows.map((row) => {
          const own = isOwn?.(row) ? { className: styles.own, tabIndex: -1, 'data-own': '' } : {};
          return (
            <tr key={keyOf(row)} role="row" {...own}>
              {columns.map(({ name, kind, cell }) =>
                kind === 'name' ? (
                  <th key={name} role="rowheader" scope="row" className={styles.name}>
                    {cell(row)}
                  </th>
                ) : (
                  <td key={name} role="cell" className={styles[kind]} data-label={name}>
                    {cell(row)}
                  </td>
                ),
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Tells a built-in bot from a player in words, as well as in color. */
export const BuiltIn = () => <span className={styles.builtIn}> built-in bot</span>;

/** Says more to a screen reader, where the rest of the row says it to everyone else. */
export const Spoken = ({ children }: { children: ReactNode }) => (
  <span className={styles.spoken}>{children}</span>
);
