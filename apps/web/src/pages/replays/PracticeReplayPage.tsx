import { useEffect, useState } from 'react';
import { useLocation, useParams } from 'react-router';
import { castOf, playAgain } from '../../practice/match.ts';
import { KEPT, practiceStore, type FoundMatch } from '../../practice/store.ts';
import { Replay } from '../../replay/Replay.tsx';
import { useScripts } from '../../scripts/useScripts.ts';
import { fetchAhead, loadArena, loadWorkshop } from '../../screens.ts';
import { ButtonLink } from '../../ui/ButtonLink.tsx';
import { MessagePage } from '../../ui/MessagePage.tsx';
import { Notice } from '../../ui/Notice.tsx';
import { usePageTitle } from '../../ui/usePageTitle.ts';
import { loadBlockEditor } from '../workshop/LazyBlockEditor.tsx';
import { loadTextEditor } from '../workshop/LazyTextEditor.tsx';
import { SaveNotice } from '../workshop/SaveNotice.tsx';
import { scriptLink } from '../workshop/workshopLink.ts';
import styles from './PracticeReplayPage.module.css';

const whyNotStored = {
  full: 'This browser has no room left for the game',
  unavailable: 'This browser doesn’t let the game store anything',
};
const matchIsLost = 'so this match isn’t saved. After a reload it’s gone.';
const bothAreLost =
  'so this match and the latest version of your script aren’t saved. After a reload they’re gone. To keep the script, open it and export it.';

const notFound = {
  missing: {
    title: 'Replay not found',
    message: `It isn’t in this browser. A practice match stays in the browser it was played in, which keeps the last ${KEPT}.`,
  },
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
  const { key } = useLocation();
  const visit = `${key} ${id}`;
  return <Visit key={visit} visit={visit} id={id} />;
}

/** The turn that each visit was left at, for going back to it. A reload starts again. */
const lastTurns = new Map<string, number>();

function Visit({ visit, id }: { visit: string; id: string }) {
  const [found] = useState(() => practiceStore.find(id));
  if (found.match) return <Found {...found} visit={visit} />;
  const { title, message } = notFound[found.reason];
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

type FoundProps = Extract<FoundMatch, { match: object }> & { visit: string };

function Found({ match, problem, visit }: FoundProps) {
  // The log and the traces aren't stored, so the match is played again (ADR-006).
  const [played] = useState(() => playAgain(match));
  const { seed, opponent, script } = match;
  const cast = castOf(match);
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
      <Replay
        {...{ ...played, cast, script }}
        kind="practice"
        start={lastTurns.get(visit)}
        onClose={(turn) => lastTurns.set(visit, turn)}
      />
    </div>
  );
}
