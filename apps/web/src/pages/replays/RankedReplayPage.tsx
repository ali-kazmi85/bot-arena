import { botIdSchema, idSchema, type BotId } from '@bot-arena/contracts';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocation, useParams } from 'react-router';
import { SignInLink } from '../../account/SignInLink.tsx';
import type { Account } from '../../account/store.ts';
import { accountStore, useAccount } from '../../account/useAccount.ts';
import { accountIsLimited, useAccountRetry } from '../../account/useAccountRetry.ts';
import { ask, type Refusal, type WatchedMatch } from '../../ranked/api.ts';
import { askAs } from '../../ranked/askAs.ts';
import { useLoader } from '../../ranked/useLoader.ts';
import { waitText } from '../../ranked/words.ts';
import { openReplay } from '../../replay/openReplay.ts';
import { Replay } from '../../replay/Replay.tsx';
import { Button } from '../../ui/Button.tsx';
import { ButtonLink } from '../../ui/ButtonLink.tsx';
import { MessagePage } from '../../ui/MessagePage.tsx';
import { Notice } from '../../ui/Notice.tsx';
import { RetryButton } from '../../ui/RetryButton.tsx';
import { usePageTitle } from '../../ui/usePageTitle.ts';
import { EditSubmitted } from './EditSubmitted.tsx';
import { lastTurns } from './lastTurns.ts';
import { botsToAskFor, castOf, extrasOf, sideOf, submittedBy } from './rankedReplay.ts';
import styles from './ReplayPage.module.css';
import { useTraces, type Missing } from './useTraces.ts';

const load = (id: string, signal: AbortSignal) => ask('getMatch', { id, signal });

/** Any ranked match, for everyone. Only what belongs to the viewer or is public comes with it. */
export function RankedReplayPage() {
  const { id = '' } = useParams();
  const { key } = useLocation();
  if (!idSchema.safeParse(id).success) {
    return (
      <NotFound message="This address isn’t complete, or something in it is wrong. Check that you have all of the link." />
    );
  }
  const visit = `${key} ${id}`;
  return <Visit key={visit} visit={visit} id={id} />;
}

const NotFound = ({ message }: { message: string }) => (
  <MessagePage title="Replay not found" message={message}>
    <ButtonLink variant="main" to="/leaderboard">
      See the leaderboard
    </ButtonLink>
    <ButtonLink variant="text" to="/replays">
      See your replays
    </ButtonLink>
  </MessagePage>
);

const Loading = () => <p role="status">The replay is loading…</p>;

function Visit({ visit, id }: { visit: string; id: string }) {
  const { shown, refusal, isAsking, retry } = useLoader(id, load);
  const account = useAccount();
  const { kind } = account;
  // Once it's there, the match stays while the browser's sign-in changes. What is private goes.
  const [isSettled, setIsSettled] = useState(kind !== 'loading');
  if (!isSettled && kind !== 'loading') setIsSettled(true);
  const [hadSession, setHadSession] = useState(kind !== 'signed-out');
  if (!hadSession && kind !== 'signed-out') setHadSession(true);

  if (refusal) return <Refused {...{ refusal, isAsking }} onRetry={retry} />;
  if (!shown || !isSettled) return <Loading />;
  const match = shown.value;
  const you = account.kind === 'signed-in' ? sideOf(match.players, account.me.id) : undefined;
  return (
    <Watch
      // What was one player's is never there for the next one.
      key={you && account.kind === 'signed-in' ? account.me.id : 'visitor'}
      notice={<AccountNotice account={account} hadSession={hadSession} />}
      {...{ visit, match, you }}
    />
  );
}

interface RefusedProps {
  refusal: Refusal<'getMatch'>;
  isAsking: boolean;
  onRetry: () => void;
}

function Refused({ refusal: { error, retryAfter }, isAsking, onRetry }: RefusedProps) {
  if (error === 'not-found' || error === 'invalid-request') {
    return (
      <NotFound message="There’s no ranked match at this address. It can be watched as soon as all ten matches of its series are done." />
    );
  }
  if (error === 'rate-limited') {
    return (
      <MessagePage
        title="The replay comes in a moment"
        message={`The server is getting too many requests right now. This page goes on by itself in ${waitText(retryAfter)}.`}
      >
        {null}
      </MessagePage>
    );
  }
  const [title, message] =
    error === 'replay-mismatch'
      ? [
          'This replay can’t be shown',
          'The server played this match again, and it didn’t come out the same. So it isn’t shown. Its result still counts.',
        ]
      : error === 'no-answer'
        ? ['The server can’t be reached', 'Check your connection, then try again.']
        : [
            'This replay can’t be shown',
            'Something went wrong on the server. Try again in a moment.',
          ];
  return (
    <MessagePage title={title} message={message}>
      <RetryButton variant="main" {...{ isAsking, onRetry }} />
      <ButtonLink variant="text" to="/leaderboard">
        See the leaderboard
      </ButtonLink>
    </MessagePage>
  );
}

/**
 * Says what may be missing while nobody knows whose match this is. It's the same for everyone, so it
 * doesn't tell the next person at this computer who was there before.
 */
function AccountNotice({ account, hadSession }: { account: Account; hadSession: boolean }) {
  const { isUnavailable, isLimited, isAsking, onRetry } = useAccountRetry();
  if (isLimited) {
    return (
      <Notice
        message={`${accountIsLimited} If you played in this match, your script and what its sensors saw come with it.`}
      />
    );
  }
  if (isUnavailable) {
    return (
      <Notice message="Your account can’t be reached. If you played in this match, your script and what its sensors saw are missing.">
        <RetryButton variant="secondary" {...{ isAsking, onRetry }} />
      </Notice>
    );
  }
  if (account.kind === 'signed-out' && (hadSession || account.hasExpired)) {
    return (
      <Notice message="You’re signed out. If you played in this match, sign in again to see your script and what its sensors saw.">
        <SignInLink>Sign in again</SignInLink>
      </Notice>
    );
  }
  return null;
}

interface WatchProps {
  visit: string;
  match: WatchedMatch;
  you: BotId | undefined;
  notice: ReactNode;
}

function Watch({ visit, match, you, notice }: WatchProps) {
  const { players, log, id } = match;
  const cast = useMemo(() => castOf(players, you), [players, you]);
  usePageTitle(`${cast.names.A} against ${cast.names.B}`);
  const problem = useMemo(() => openReplay(log, { cast }).problem, [log, cast]);
  const bots = useMemo(() => (problem === null ? botsToAskFor(cast) : []), [cast, problem]);
  const [isStill] = useState(() => accountStore.hold());
  const [askFor] = useState(() => {
    const askForPlayer = askAs(ask, isStill, () => void accountStore.look());
    // A built-in bot's is the same for everyone.
    return { A: ask, B: ask, ...(you && { [you]: askForPlayer }) };
  });
  const { result, isAsking, again } = useTraces(id, bots, askFor);
  const hasExpired = you !== undefined && result?.missing[you]?.error === 'signed-out';
  useEffect(() => {
    if (hasExpired) void accountStore.lookAgain();
  }, [hasExpired]);

  if (problem !== null) {
    return (
      <MessagePage title="This replay can’t be shown" message={problem}>
        <Button
          variant="main"
          onClick={() => {
            window.location.reload();
          }}
        >
          Reload the page
        </Button>
        <ButtonLink variant="text" to="/leaderboard">
          See the leaderboard
        </ButtonLink>
      </MessagePage>
    );
  }
  if (!result) return <Loading />;
  const { traces, missing, round } = result;
  const submitted = submittedBy(cast, traces);
  return (
    <div className={styles.page}>
      {notice}
      {Object.keys(missing).length > 0 && (
        <Notice message={missingText(missing, cast.names, you)}>
          <RetryButton variant="secondary" isAsking={isAsking} onRetry={again} />
        </Notice>
      )}
      <Replay
        key={round}
        log={log}
        {...extrasOf(cast, traces)}
        kind="ranked"
        start={lastTurns.get(visit)}
        onTurn={(place) => lastTurns.set(visit, place)}
        editLink={
          submitted
            ? (place) => <EditSubmitted {...{ submitted, cast, isStill, ...place }} />
            : undefined
        }
      />
    </div>
  );
}

/** Says what the viewer could see but didn't get, and what helps. */
function missingText(missing: Missing, names: Record<BotId, string>, you: BotId | undefined) {
  const bots = botIdSchema.options.filter((bot) => missing[bot]);
  const whose = bots.map((bot) => (bot === you ? 'your' : `${names[bot]}’s`)).join(' and ');
  const what = `This is the whole match, but without ${whose} script and what the sensors saw.`;
  const refusals = Object.values(missing);
  const limited = refusals.find(({ error }) => error === 'rate-limited');
  if (limited) {
    return `${what} The server is getting too many requests right now. Wait ${waitText(limited.retryAfter)}, then try again.`;
  }
  if (refusals.some(({ error }) => error === 'no-answer')) {
    return `${what} The server can’t be reached. Check your connection, then try again.`;
  }
  return `${what} Something went wrong on the server. Try again in a moment.`;
}
