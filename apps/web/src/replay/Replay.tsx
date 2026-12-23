import { useEffect, useState, type ComponentProps } from 'react';
import { Notice } from '../ui/Notice.tsx';
import type { Cast } from './cast.ts';
import { Playback } from './playback.ts';
import { openReplay, type Extras, type Replay as CheckedReplay } from './openReplay.ts';
import { ReplayPlayer } from './ReplayPlayer.tsx';

type Kind = ComponentProps<typeof ReplayPlayer>['kind'];

interface Props extends Extras {
  /** Checked here, so it can come from anywhere. Only its first value is used, as with the others. */
  log: unknown;
  kind: Kind;
}

function Loaded({ replay, ...about }: { replay: CheckedReplay; cast: Cast; kind: Kind }) {
  const [playback] = useState(() => new Playback(replay.log.turns.length, window));
  useEffect(
    () => () => {
      playback.pause();
    },
    [playback],
  );
  return <ReplayPlayer {...{ replay, playback, ...about }} />;
}

/**
 * Shows a match, or says why it can't. It fills its place's height. Give each match a `key` of its
 * own, so that another one starts from the beginning. It has to be inside a router, for “Edit line N”.
 */
export function Replay({ log, kind, ...extras }: Props) {
  const [{ replay, problem }] = useState(() => openReplay(log, extras));
  return (
    <>
      {problem !== null && <Notice message={problem} />}
      {replay && <Loaded {...{ replay, kind }} cast={extras.cast} />}
    </>
  );
}
