import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { castOf, playAgain, type PracticeMatch } from '../../practice/match.ts';
import { KEPT, practiceStore, type KeptMatch } from '../../practice/store.ts';
import { dateText, resultText } from '../../ranked/words.ts';
import { ButtonLink } from '../../ui/ButtonLink.tsx';
import { Spoken, Table, type Column } from '../../ui/Table.tsx';
import { ScriptName } from '../workshop/ScriptName.tsx';
import { practiceReplayLink } from './replayLink.ts';
import styles from './ReplaysPage.module.css';

interface Row extends Omit<KeptMatch, 'found'> {
  match: PracticeMatch;
  isSaved: boolean;
}

function look() {
  const kept = practiceStore.all();
  const rows = kept.flatMap(({ found, ...about }): Row[] =>
    found.match ? [{ ...about, match: found.match, isSaved: found.problem === null }] : [],
  );
  return { rows, unreadable: kept.length - rows.length, isAvailable: practiceStore.isAvailable() };
}

/** Every practice match that this browser keeps, for whoever uses it. */
export function PracticeMatches() {
  const [{ rows, unreadable, isAvailable }, setKept] = useState(look);
  // Another tab may have run one, which can also push out the oldest.
  useEffect(() => {
    const update = () => {
      setKept(look());
    };
    window.addEventListener('storage', update);
    window.addEventListener('pageshow', update);
    return () => {
      window.removeEventListener('storage', update);
      window.removeEventListener('pageshow', update);
    };
  }, []);
  const results = useResults(rows);
  const columns = useMemo(() => columnsFor(results), [results]);

  return (
    <section className={styles.section} aria-labelledby="practice">
      <h2 id="practice">Practice matches</h2>
      {!isAvailable && (
        <p>
          This browser doesn’t let the game store anything, so a practice match is gone after a
          reload.
        </p>
      )}
      {rows.length > 0 ? (
        <>
          <p>The newest first. This browser keeps the last {KEPT}, and nobody else can see them.</p>
          <Table labelledBy="practice" columns={columns} rows={rows} keyOf={({ id }) => id} />
        </>
      ) : (
        <div className={styles.way}>
          <p>There are no practice matches to watch yet. Pick a bot and run one.</p>
          <ButtonLink variant="main" to="/">
            Choose a bot
          </ButtonLink>
        </div>
      )}
      {unreadable > 0 && (
        <p>
          {unreadable === 1 ? '1 more match' : `${unreadable} more matches`} in this browser can’t
          be shown: the data is damaged, or from another version of the game. Your scripts aren’t
          affected.
        </p>
      )}
    </section>
  );
}

/** The player is always bot A. */
const outcomes = { A: 'win', B: 'loss', none: 'draw' } as const;

/**
 * How each match ended. That isn't stored, so they're played again, one after the other once the
 * list is on the screen. `null` is a match that the game would play differently now.
 */
function useResults(rows: readonly Row[]): ReadonlyMap<string, string | null> {
  const [results, setResults] = useState<ReadonlyMap<string, string | null>>(new Map());
  const next = rows.find(({ id }) => !results.has(id));
  useEffect(() => {
    if (!next) return;
    const timer = setTimeout(() => {
      const result = playAgain(next.match)?.log.result;
      const text = result ? resultText(outcomes[result.winner ?? 'none'], result) : null;
      setResults((last) => new Map(last).set(next.id, text));
    });
    return () => {
      clearTimeout(timer);
    };
  }, [next]);
  return results;
}

const columnsFor = (results: ReadonlyMap<string, string | null>): readonly Column<Row>[] => [
  {
    name: 'Match',
    kind: 'name',
    cell: ({ match, isSaved }) => {
      const { names } = castOf(match);
      return (
        <>
          <ScriptName name={names.A} /> against {names.B}
          {!isSaved && <span className={styles.muted}> not saved</span>}
        </>
      );
    },
  },
  {
    name: 'Result',
    kind: 'text',
    cell: ({ id }) => (results.has(id) ? (results.get(id) ?? 'The game has changed') : '…'),
  },
  {
    name: 'Seed',
    kind: 'text',
    cell: ({ match }) => <span className={styles.seed}>{match.seed}</span>,
  },
  { name: 'Played', kind: 'text', cell: ({ playedAt }) => dateText(playedAt) ?? 'Unknown' },
  {
    name: 'Replay',
    kind: 'link',
    cell: ({ id, match, playedAt }) => {
      const { names } = castOf(match);
      return (
        <Link to={practiceReplayLink(id)}>
          Watch
          <Spoken>
            {' '}
            <bdi>{names.A}</bdi> against {names.B}, seed {match.seed}, {dateText(playedAt)}
          </Spoken>
        </Link>
      );
    },
  },
];
