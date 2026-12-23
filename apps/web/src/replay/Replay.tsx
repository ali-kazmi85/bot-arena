import { useEffect, useEffectEvent, useState, type ComponentProps } from 'react';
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
  /** The turn to open at. Without it, that's the start. */
  start?: number | undefined;
  /** Called with the turn it was at when it closes. */
  onClose?: ((turn: number) => void) | undefined;
}

type LoadedProps = Pick<Props, 'kind' | 'start' | 'onClose'> & {
  replay: CheckedReplay;
  cast: Cast;
};

function Loaded({ replay, start, onClose, ...about }: LoadedProps) {
  const [playback] = useState(() => {
    const opened = new Playback(replay.log.turns.length, window);
    opened.goTo(start ?? 0);
    return opened;
  });
  const close = useEffectEvent(() => {
    playback.pause();
    onClose?.(playback.turn);
  });
  useEffect(
    () => () => {
      close();
    },
    [],
  );
  return <ReplayPlayer {...{ replay, playback, ...about }} />;
}

/**
 * Shows a match, or says why it can't. It fills its place's height. Give each match a `key` of its
 * own, so that another one starts from the beginning. It has to be inside a router, for “Edit line N”.
 */
export function Replay({ log, kind, start, onClose, ...extras }: Props) {
  const [{ replay, problem }] = useState(() => openReplay(log, extras));
  return (
    <>
      {problem !== null && <Notice message={problem} />}
      {replay && <Loaded {...{ replay, kind, start, onClose }} cast={extras.cast} />}
    </>
  );
}
