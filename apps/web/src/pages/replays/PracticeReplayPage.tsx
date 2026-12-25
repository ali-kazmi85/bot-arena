import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { castOf, playAgain } from '../../practice/match.ts';
import { nextRival } from '../../practice/rivalProgress.ts';
import { KEPT, type FoundMatch } from '../../practice/store.ts';
import { findWatched, type InSet } from '../../practice/watched.ts';
import { Replay } from '../../replay/Replay.tsx';
import { useScripts } from '../../scripts/useScripts.ts';
import { fetchAhead, loadArena, loadWorkshop } from '../../screens.ts';
import { ButtonLink } from '../../ui/ButtonLink.tsx';
import { MessagePage } from '../../ui/MessagePage.tsx';
import { Notice } from '../../ui/Notice.tsx';
import { rivalProgress, useBeaten } from '../../practice/useBeaten.ts';
import { usePageTitle } from '../../ui/usePageTitle.ts';
import { rivalsLink } from '../rivals/rivalsLink.ts';
import { loadBlockEditor } from '../workshop/LazyBlockEditor.tsx';
import { loadTextEditor } from '../workshop/LazyTextEditor.tsx';
import { SaveNotice } from '../workshop/SaveNotice.tsx';
import { scriptLink } from '../workshop/workshopLink.ts';
import { justRun, lastTurns } from './lastTurns.ts';
import { hidesResult, noteResultShown } from './replayLink.ts';
import styles from './ReplayPage.module.css';
import { TestBar } from './TestBar.tsx';

const whyNotStored = {
  full: 'This browser has no room left for the game',
  unavailable: 'This browser doesn’t let the game store anything',
};
const matchIsLost = 'so this match isn’t saved. After a reload it’s gone.';
const bothAreLost =
  'so this match and the latest version of your script aren’t saved. After a reload they’re gone. To keep the script, open it and export it.';

const missing = (what: string) => ({
  title: 'Replay not found',
  message: `It isn’t in this browser. A practice match stays in the browser it was played in, which keeps the last ${what}.`,
});
const notFound = {
  missing: missing(`${KEPT}`),
  newer: {
    title: 'This replay can’t be shown',
    message:
      'A newer version of the game saved it. Refresh the page to get that version, then try again.',
  },
  'no-opponent': {
    title: 'This replay can’t be shown',
    message: 'The game no longer has the bot that this match was against.',
  },
  damaged: {
    title: 'This replay can’t be shown',
    message: 'Its stored data is damaged. Your scripts aren’t affected.',
  },
};

export function PracticeReplayPage() {
  const { id = '' } = useParams();
  const location = useLocation();
  const visit = `${location.key} ${id}`;
  return <Visit key={visit} visit={visit} id={id} isHidden={hidesResult(location.state)} />;
}

interface VisitProps {
  visit: string;
  id: string;
  /** Whether the player hasn't seen the result yet. */
  isHidden: boolean;
}

function Visit({ visit, id, isHidden }: VisitProps) {
  const [{ found, inSet, isOfSet }] = useState(() => findWatched(id));
  if (found.match) {
    const startsItself = isHidden && justRun.has(id) && !lastTurns.has(visit);
    return <Found {...found} {...{ inSet, visit, isHidden, startsItself }} />;
  }
  if (found.reason === 'face-down') {
    return (
      <MessagePage
        title="This square isn’t turned over yet"
        message="Turn over the results of the challenge first. Then you can watch its matches."
      >
        <ButtonLink variant="main" to={rivalsLink(inSet?.test.script.id ?? '')}>
          Back to the rivals
        </ButtonLink>
      </MessagePage>
    );
  }
  const { title, message } =
    isOfSet && found.reason === 'missing'
      ? missing(`${KEPT} tests and ${KEPT} challenges`)
      : notFound[found.reason];
  return (
    <MessagePage title={title} message={message}>
      <ButtonLink variant="main" to="/">
        Choose a bot
      </ButtonLink>
      <ButtonLink variant="text" to="/workshop">
        See your scripts
      </ButtonLink>
    </MessagePage>
  );
}

type FoundProps = Extract<FoundMatch, { match: object }> &
  Omit<VisitProps, 'id'> & {
    /** The test or the challenge it was one of. */
    inSet: InSet | null;
    startsItself: boolean;
  };

function Found({ match, problem, inSet, visit, isHidden, startsItself }: FoundProps) {
  // The log and the traces aren't stored, so the match is played again (ADR-006).
  const [played] = useState(() => playAgain(match));
  const { seed, opponent, script } = match;
  const [cast] = useState(() => castOf(match, rivalProgress.getSnapshot()));
  const next = nextRival(useBeaten());
  const { scripts } = useScripts();
  const now = scripts.find(({ id }) => id === script.id);
  usePageTitle(`${cast.names.A} against ${cast.names.B}`);
  const { type } = script.content;
  useEffect(() => {
    fetchAhead(loadArena, loadWorkshop, type === 'blocks' ? loadBlockEditor : loadTextEditor);
  }, [type]);

  if (!played) {
    return (
      <MessagePage
        title="This replay can’t be shown"
        message="The game has changed since this match, so it wouldn’t be the same match any more. You can run it again as the game is now."
      >
        <ButtonLink
          variant="main"
          to={scriptLink(script.id)}
          state={{ practice: { seed, opponent } }}
        >
          Open your script
        </ButtonLink>
      </MessagePage>
    );
  }
  return (
    <div className={styles.page}>
      {problem === null ? (
        <SaveNotice script={now} />
      ) : (
        <Notice message={`${whyNotStored[problem]}, ${now?.problem ? bothAreLost : matchIsLost}`} />
      )}
      {inSet && <TestBar {...inSet} />}
      <Replay
        {...{ ...played, cast, script }}
        kind="practice"
        start={lastTurns.get(visit)}
        onTurn={(place) => lastTurns.set(visit, place)}
        onReveal={noteResultShown}
        {...{ isHidden, startsItself }}
        next={
          now && next && !inSet && <Link to={rivalsLink(now.id)}>Next: challenge {next.name}</Link>
        }
      />
    </div>
  );
}
