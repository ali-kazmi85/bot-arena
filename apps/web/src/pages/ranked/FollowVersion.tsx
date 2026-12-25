import type { Version } from '@bot-arena/contracts';
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { accountStore } from '../../account/useAccount.ts';
import { ask, type Ask } from '../../ranked/api.ts';
import { askAs } from '../../ranked/askAs.ts';
import { browserClock } from '../../ranked/clock.ts';
import { handover, ignoreHeldEnter } from '../../ranked/handover.ts';
import { VersionWatch } from '../../ranked/versionWatch.ts';
import { headline, lastOpponent } from '../../ranked/words.ts';
import { Notice } from '../../ui/Notice.tsx';
import { usePageTitle } from '../../ui/usePageTitle.ts';
import { Failed } from './Failed.tsx';
import { Progress } from './Progress.tsx';
import { Results } from './Results.tsx';
import styles from './Results.module.css';
import { useResultsReveal, type ResultsReveal } from './useResultsReveal.ts';
import { CutOff, Limited, Loading, NotFound, tooMany } from './VersionMessages.tsx';

type Status = Version['ranking']['status'];

/** One version of the signed-in player: its ranking, or how that ended. */
export function FollowVersion({ id }: { id: string }) {
  // The player whose screen this is. The one that comes after them gets a new one.
  const [askForPlayer] = useState(() =>
    askAs(ask, accountStore.hold(), () => void accountStore.look()),
  );
  const [watch] = useState(() => new VersionWatch({ ...browserClock, ask: askForPlayer }, id));
  const { version, end, trouble, isSlow } = useSyncExternalStore(
    watch.subscribe,
    watch.getSnapshot,
  );

  useEffect(() => {
    // Also when it has ended: someone else can be signed in by now, and then it isn't theirs.
    const refresh = () => {
      if (document.visibilityState === 'visible') watch.refresh();
    };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('pageshow', refresh);
    window.addEventListener('online', refresh);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('pageshow', refresh);
      window.removeEventListener('online', refresh);
    };
  }, [watch]);
  useEffect(() => {
    if (end === 'signed-out') void accountStore.lookAgain();
  }, [end]);

  // The player who has just submitted it waits for news, even if it's over by the first answer.
  const [isAwaited] = useState(() => handover.submitted === id);
  useEffect(() => {
    handover.submitted = null;
  }, []);
  /** What was there on arrival is read as part of the page. */
  const [first, setFirst] = useState<Status | null>(null);
  const status = version?.ranking.status ?? null;
  if (first === null && status !== null) setFirst(status);
  /** Stays, because a retry can end just as the page found it. */
  const [hasMoved, setHasMoved] = useState(false);
  if (first !== null && status !== first && !hasMoved) setHasMoved(true);
  const { reveal, wasHidden } = useResultsReveal(id, version?.ranking);
  const isNews = isAwaited || first === 'ranking' || hasMoved || wasHidden;

  let screen: ReactNode;
  if (end === 'not-found') {
    screen = <NotFound />;
  } else if (version) {
    screen = (
      <>
        {trouble === 'rate-limited' && <Notice message={tooMany} />}
        {trouble === 'cut-off' && (
          <Notice message="The server can’t be reached right now. This page keeps trying, and shows how things are as soon as it can." />
        )}
        <Shown {...{ version, isSlow, watch, reveal }} ask={askForPlayer} />
      </>
    );
  } else if (trouble === 'rate-limited') {
    screen = <Limited />;
  } else {
    screen = trouble ? <CutOff onRetry={watch.refresh} /> : <Loading />;
  }
  return (
    <>
      {/* Here from the start, because a screen reader only hears what changes in it. */}
      <span className={styles.spoken} role="status">
        {version && isNews && spoken(version, reveal)}
      </span>
      {screen}
    </>
  );
}

interface ShownProps {
  version: Version;
  isSlow: boolean;
  reveal: ResultsReveal;
  watch: VersionWatch;
  ask: Ask;
}

/** What a screen reader hears when the ranking gets somewhere. Every single step would be too much. */
function spoken({ botName, ranking }: Version, { shown, total }: ResultsReveal): string {
  switch (ranking.status) {
    case 'ranking':
      return ranking.matchesTotal === null ? '' : `Playing ${ranking.matchesTotal} matches.`;
    case 'ranked':
      if (shown < total) return lastOpponent(ranking.series, shown);
      return `The ranking is done. ${botName} ${headline(ranking)}.`;
    case 'failed':
      return 'The ranking stopped before it was done.';
  }
}

function Shown({ version, isSlow, watch, reveal, ask }: ShownProps) {
  const { ranking } = version;
  const { status } = ranking;
  usePageTitle({ ranking: 'Ranking', ranked: 'Ranked results', failed: 'Ranking stopped' }[status]);
  const area = useRef<HTMLDivElement>(null);

  // The button that went on with the ranking is gone afterwards.
  const shown = useRef(status);
  useEffect(() => {
    if (shown.current === status) return;
    shown.current = status;
    if (document.activeElement === document.body) area.current?.focus();
  }, [status]);

  let screen: ReactNode;
  if (ranking.status === 'ranking') {
    screen = <Progress version={version} ranking={ranking} isSlow={isSlow} />;
  } else if (ranking.status === 'ranked') {
    screen = <Results {...{ version, ranking, reveal }} />;
  } else {
    screen = <Failed version={version} series={ranking.series} watch={watch} ask={ask} />;
  }
  return (
    <div className={styles.page} ref={area} tabIndex={-1} onKeyDown={ignoreHeldEnter}>
      {screen}
    </div>
  );
}
