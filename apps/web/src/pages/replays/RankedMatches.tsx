import { idSchema, type MatchSummary, type Me } from '@bot-arena/contracts';
import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { accountStore } from '../../account/useAccount.ts';
import { ask } from '../../ranked/api.ts';
import { askAs } from '../../ranked/askAs.ts';
import { faceDownIn, loadMatches, type FaceDown } from '../../ranked/faceDown.ts';
import { useLoader } from '../../ranked/useLoader.ts';
import { unseen, useUnseen } from '../../ranked/useUnseen.ts';
import { dateText, resultText } from '../../ranked/words.ts';
import { LoadProblem } from '../../ui/LoadProblem.tsx';
import { PageLink } from '../../ui/PageLink.tsx';
import { useScrollBack } from '../../ui/useScrollBack.ts';
import { BuiltIn, Spoken, Table, type Column } from '../../ui/Table.tsx';
import { versionLink } from '../ranked/rankedLink.ts';
import { rankedReplayLink, replaysLink } from './replayLink.ts';
import styles from './ReplaysPage.module.css';

const NEWEST = '';

interface Props {
  me: Me;
  /** The match that the page starts after. `null` is the newest page. */
  before: string | null;
}

/** The signed-in player's own ranked matches. Anyone could ask for them, but only they get a list. */
export function RankedMatches({ me, before }: Props) {
  const ids = [...useUnseen().keys()];
  const [known, setKnown] = useState(ids);
  // Such as one whose submission was answered only now. The list may show its results already.
  const added = ids.filter((id) => !known.includes(id));
  if (added.length > 0) setKnown([...known, ...added]);
  if (before !== null && !idSchema.safeParse(before).success) {
    return (
      <Nothing message="This address doesn’t lead to a page of your matches.">
        <Link to={replaysLink()}>See the newest</Link>
      </Nothing>
    );
  }
  return <List key={known.join()} me={me} before={before} />;
}

function List({ me, before }: Props) {
  const [load] = useState(() => {
    const askForPlayer = askAs(ask, accountStore.hold(), () => void accountStore.look());
    return async (page: string, signal: AbortSignal) => {
      const query = { player: me.id, ...(page !== NEWEST && { before: page }) };
      const unseenIds = () => unseen.all().map(({ id }) => id);
      const answer = await loadMatches(askForPlayer, query, unseenIds, signal);
      // The session ended on the server. Once the account knows, the way to sign in is here instead.
      if (answer.refusal?.error === 'signed-out') await accountStore.lookAgain();
      return answer;
    };
  });
  const { shown, isCurrent, refusal, isAsking, retry } = useLoader(before ?? NEWEST, load);

  const seen = useUnseen();
  const versions = shown?.value.versions;
  const columns = useMemo(() => columnsFor(faceDownIn(versions ?? [], seen)), [versions, seen]);
  useScrollBack(isCurrent);

  if (refusal) return <LoadProblem name="Your list" {...{ refusal, isAsking }} onRetry={retry} />;
  if (!shown) return <p role="status">Your list is loading…</p>;
  const { matches, more } = shown.value;
  const last = matches.at(-1);
  if (isCurrent && !last) return <Empty me={me} isOlder={before !== null} />;
  // The next page starts at its top, and the keyboard with it: `Layout` puts it there.
  const toTop = () => {
    (document.activeElement as HTMLElement | null)?.blur();
    window.scrollTo(0, 0);
  };
  return (
    <>
      <p>The newest first. Everyone can watch them, but only you see your script beside one.</p>
      <Table
        labelledBy="ranked"
        columns={columns}
        rows={matches}
        keyOf={({ id }) => id}
        isBusy={!isCurrent}
      />
      <div className={styles.paging}>
        <p role="status">
          {isCurrent ? countText(matches.length, before) : 'Your list is loading…'}
        </p>
        <nav aria-label="Pages of your ranked matches">
          <PageLink to={before === null ? null : replaysLink()} onFollow={toTop}>
            Newest
          </PageLink>
          <PageLink to={isCurrent && more && last ? replaysLink(last.id) : null} onFollow={toTop}>
            Older
          </PageLink>
        </nav>
      </div>
    </>
  );
}

const countText = (count: number, before: string | null) =>
  `${before === null ? 'Newest' : 'Older'} matches: ${count}`;

function Empty({ me: { activeVersion }, isOlder }: { me: Me; isOlder: boolean }) {
  if (isOlder) {
    return (
      <Nothing message="You have no matches this far back.">
        <Link to={replaysLink()}>See the newest</Link>
      </Nothing>
    );
  }
  if (activeVersion) {
    return (
      <Nothing message="Your bot has no finished matches yet. They’re listed here as soon as the first ten are done.">
        <Link to={versionLink(activeVersion.id)}>See how its ranking is going</Link>
      </Nothing>
    );
  }
  return (
    <Nothing message="You haven’t submitted a bot yet. Open a script and choose “Submit to ranked play”.">
      <Link to="/workshop">See your scripts</Link>
    </Nothing>
  );
}

const Nothing = ({ message, children }: { message: string; children: ReactNode }) => (
  <div className={styles.way}>
    <p>{message}</p>
    {children}
  </div>
);

/** `faceDown` has the matches whose results the player has still to turn over. */
const columnsFor = (faceDown: FaceDown): readonly Column<MatchSummary>[] => [
  {
    name: 'Opponent',
    kind: 'name',
    cell: ({ opponent }) => (
      <>
        {opponent.name}
        {opponent.builtIn && <BuiltIn />}
      </>
    ),
  },
  {
    name: 'Result',
    kind: 'text',
    cell: (match) =>
      faceDown.has(match.id) ? 'Not turned over yet' : resultText(match.outcome, match),
  },
  { name: 'Played', kind: 'text', cell: ({ playedAt }) => dateText(Date.parse(playedAt)) },
  {
    name: 'Replay',
    kind: 'link',
    cell: (match) => {
      const versionId = faceDown.get(match.id);
      if (versionId !== undefined) {
        return (
          <Link to={versionLink(versionId)}>
            Turn over
            <Spoken> the results, with the match against {match.opponent.name}</Spoken>
          </Link>
        );
      }
      return (
        <Link to={rankedReplayLink(match.id)}>
          Watch
          <Spoken>
            {' '}
            the match against {match.opponent.name}, {resultText(match.outcome, match)}
          </Spoken>
        </Link>
      );
    },
  },
];
