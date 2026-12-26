import {
  DEFAULT_PAGE_SIZE,
  MATCHES_PER_SERIES,
  type Leaderboard,
  type LeaderboardEntry,
} from '@bot-arena/contracts';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { useAccount } from '../../account/useAccount.ts';
import { ask } from '../../ranked/api.ts';
import { useLoader } from '../../ranked/useLoader.ts';
import { outcomeOrder, outcomes, ratingText } from '../../ranked/words.ts';
import { useScripts } from '../../scripts/useScripts.ts';
import { ButtonLink } from '../../ui/ButtonLink.tsx';
import { LoadProblem } from '../../ui/LoadProblem.tsx';
import { PageLink } from '../../ui/PageLink.tsx';
import { BuiltIn, Spoken, Table, type Column } from '../../ui/Table.tsx';
import { useScrollBack } from '../../ui/useScrollBack.ts';
import { usePageTitle } from '../../ui/usePageTitle.ts';
import { rankedReplayLink } from '../replays/replayLink.ts';
import { FindPlace } from './FindPlace.tsx';
import { improveLink } from './improveLink.ts';
import { leaderboardLink, pageOf, readPage } from './leaderboardLink.ts';
import styles from './LeaderboardPage.module.css';

const load = (page: string, signal: AbortSignal) =>
  ask('getLeaderboard', { query: { page }, signal });

/** Design 07-leaderboard. Everyone can see it. */
export function LeaderboardPage() {
  usePageTitle('Leaderboard');
  const [search] = useSearchParams();
  const page = readPage(search);
  const account = useAccount();
  const { scripts } = useScripts();
  const improve = improveLink(account, scripts);
  return (
    <div className={styles.page}>
      <div className={styles.top}>
        <div>
          <h1 id="leaderboard">Leaderboard</h1>
          <p>Block and text bots compete together.</p>
        </div>
        <ButtonLink variant="main" to={improve.to}>
          {improve.label}
        </ButtonLink>
      </div>
      {page === null ? (
        <div className={styles.empty}>
          <p>This address doesn’t lead to a page of the leaderboard.</p>
          <Link to={leaderboardLink()}>See the first page</Link>
        </div>
      ) : (
        <Board page={page} />
      )}
    </div>
  );
}

function Board({ page }: { page: number }) {
  const { shown, isCurrent, refusal, isAsking, retry } = useLoader(String(page), load);
  const account = useAccount();
  const me = account.kind === 'signed-in' ? account.me : null;
  const navigate = useNavigate();
  const area = useRef<HTMLDivElement>(null);
  /** The page that the player's own row was found on, until it's there. */
  const seeking = useRef<number>(null);
  const { key: visit } = useLocation();
  /** The visit that was for the player's own row, but came without it. */
  const [missedIn, setMissedIn] = useState<string>();
  const board = shown?.value;
  useScrollBack(isCurrent);

  useEffect(() => {
    // The player may have gone elsewhere meanwhile, or the page didn't come.
    if (seeking.current !== page || refusal) seeking.current = null;
    if (!isCurrent || seeking.current === null) return;
    seeking.current = null;
    const own = area.current?.querySelector<HTMLElement>('[data-own]');
    if (!own) setMissedIn(visit);
    // The button that was used is gone, or a new one is there.
    (own ?? area.current?.querySelector<HTMLElement>('[data-find]') ?? area.current)?.focus();
  }, [isCurrent, page, refusal, visit]);

  const isHere = (entry: LeaderboardEntry) => entry.player.id === me?.id;
  const canBeElsewhere =
    me?.activeVersion && isCurrent && board && board.total > 0 && !board.entries.some(isHere);
  const lastPage = Math.max(1, pageOf(board?.total ?? 0));

  /** On a phone, the next page starts at its top. Otherwise the buttons stay under the pointer. */
  const showTop = () => {
    const list = area.current;
    if (list && list.offsetHeight > window.innerHeight) list.scrollIntoView();
  };

  const hasRows = !refusal && board && board.entries.length > 0;
  let body: ReactNode;
  if (refusal) {
    body = <LoadProblem name="The leaderboard" {...{ refusal, isAsking }} onRetry={retry} />;
  } else if (!board) {
    body = null;
  } else if (board.entries.length === 0) {
    body = isCurrent && <Empty board={board} lastPage={lastPage} />;
  } else {
    // A server from before there were any doesn't send them.
    const hasRecords = board.entries.every(({ record }) => record);
    body = (
      <Table
        className={styles.board}
        labelledBy="leaderboard"
        columns={columnsFor(me?.id, hasRecords)}
        rows={board.entries}
        keyOf={({ player }) => player.id}
        isOwn={isHere}
        isBusy={!isCurrent}
      />
    );
  }

  return (
    <div className={styles.area} ref={area} tabIndex={-1}>
      {body}
      {hasRows && (
        <p className={styles.note}>
          A series is {MATCHES_PER_SERIES} matches. All of a player’s versions count, and so do
          matches that others’ bots played against theirs.
        </p>
      )}
      <div className={styles.bottom}>
        <div className={styles.places}>
          <p role="status">
            {isCurrent && board ? places(board) : !refusal && 'The leaderboard is loading…'}
          </p>
          {canBeElsewhere && me.activeVersion && (
            <FindPlace
              key={me.id}
              playerId={me.id}
              version={me.activeVersion}
              hasMoved={missedIn === visit}
              onFound={(rank) => {
                const target = pageOf(rank);
                seeking.current = target;
                // The page that is open is loaded again, without another step for Back.
                void navigate(leaderboardLink(target), { replace: target === page });
              }}
            />
          )}
        </div>
        {board?.total !== 0 && (
          <nav className={styles.paging} aria-label="Pages of the leaderboard">
            {/* From past the end, back to the last page there is. */}
            <PageLink
              onFollow={showTop}
              to={
                page === 1 ? null : leaderboardLink(board ? Math.min(page - 1, lastPage) : page - 1)
              }
            >
              Previous
            </PageLink>
            <PageLink
              onFollow={showTop}
              to={board && page < lastPage ? leaderboardLink(page + 1) : null}
            >
              Next
            </PageLink>
          </nav>
        )}
      </div>
    </div>
  );
}

function places({ entries, page }: Leaderboard): string {
  const [first, last] = [entries[0], entries.at(-1)];
  if (!first || !last) return page === 1 ? '' : `Page ${page} is empty.`;
  return first === last ? `Place ${first.rank}` : `Places ${first.rank} to ${last.rank}`;
}

/** Without a database there isn't even a built-in bot. */
function Empty({ board, lastPage }: { board: Leaderboard; lastPage: number }) {
  if (board.total === 0) {
    return (
      <div className={styles.empty}>
        <p>
          The leaderboard is empty, because ranked play isn’t available on this site right now. You
          can still build bots and run practice matches.
        </p>
      </div>
    );
  }
  return (
    <div className={styles.empty}>
      <p>
        Nobody is this far down. There{' '}
        {board.total === 1 ? 'is 1 place' : `are ${board.total} places`}, with {DEFAULT_PAGE_SIZE}{' '}
        on a page.
      </p>
      <Link to={leaderboardLink(lastPage)}>See the last page</Link>
    </div>
  );
}

const recordColumns = outcomeOrder.map((outcome): Column<LeaderboardEntry> => ({
  name: outcomes[outcome].words,
  kind: 'number',
  cell: ({ record }) => <span className={styles[outcome]}>{record?.[outcome]}</span>,
}));

const columnsFor = (
  playerId: string | undefined,
  hasRecords: boolean,
): readonly Column<LeaderboardEntry>[] => [
  { name: 'Rank', kind: 'number', cell: ({ rank }) => <span className={styles.rank}>{rank}</span> },
  {
    name: 'Player',
    kind: 'name',
    cell: ({ player }) => (
      <>
        {player.name}
        {player.id === playerId && <span className={styles.you}> (you)</span>}
        {player.builtIn && <BuiltIn />}
      </>
    ),
  },
  { name: 'Rating', kind: 'number', cell: ({ rating }) => <strong>{ratingText(rating)}</strong> },
  { name: 'Series played', kind: 'number', cell: ({ seriesPlayed }) => seriesPlayed },
  ...(hasRecords ? recordColumns : []),
  {
    name: 'Win rate',
    kind: 'number',
    cell: ({ winRate }) => (winRate === null ? 'None yet' : `${winRate}%`),
  },
  {
    name: 'Replay',
    kind: 'link',
    cell: ({ player, latestMatchId }) =>
      latestMatchId === null ? (
        <span className={styles.none}>No matches yet</span>
      ) : (
        <Link to={rankedReplayLink(latestMatchId)}>
          Watch latest<Spoken> match of {player.name}</Spoken>
        </Link>
      ),
  },
];
