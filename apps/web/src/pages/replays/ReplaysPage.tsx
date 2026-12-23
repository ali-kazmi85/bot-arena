import { useState } from 'react';
import { castOf } from '../../practice/match.ts';
import { practiceStore } from '../../practice/store.ts';
import { ButtonLink } from '../../ui/ButtonLink.tsx';
import { MessagePage } from '../../ui/MessagePage.tsx';
import { practiceReplayLink } from './replayLink.ts';

/** Leads to the last practice match. #35 adds ranked matches. */
export function ReplaysPage() {
  const [last] = useState(() => practiceStore.last());
  if (!last) {
    return (
      <MessagePage title="Replays" message="There are no replays to watch yet.">
        <ButtonLink variant="main" to="/">
          Choose a bot
        </ButtonLink>
      </MessagePage>
    );
  }
  const { names } = castOf(last.match);
  return (
    <MessagePage
      title="Replays"
      message={
        <>
          Your last practice match was <bdi>{names.A}</bdi> against {names.B}, seed{' '}
          {last.match.seed}.
        </>
      }
    >
      <ButtonLink variant="main" to={practiceReplayLink(last.id)}>
        Watch it
      </ButtonLink>
      <ButtonLink variant="text" to="/workshop">
        See your scripts
      </ButtonLink>
    </MessagePage>
  );
}
