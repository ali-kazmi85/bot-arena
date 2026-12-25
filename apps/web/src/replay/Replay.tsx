import { useEffect, useEffectEvent, useState, type ComponentProps, type ReactNode } from 'react';
import { Notice } from '../ui/Notice.tsx';
import type { Cast } from './cast.ts';
import { Playback } from './playback.ts';
import { openReplay, type Extras, type Replay as CheckedReplay } from './openReplay.ts';
import { openingTurn, pacesOf } from './pace.ts';
import { ReplayPlayer } from './ReplayPlayer.tsx';
import { steadySetting } from './steadySetting.ts';
import { prefersReducedMotion } from './useReducedMotion.ts';

type Kind = ComponentProps<typeof ReplayPlayer>['kind'];

interface Props extends Extras {
  /** Checked here, so it can come from anywhere. Only its first value is used, as with the others. */
  log: unknown;
  kind: Kind;
  editLink?: ComponentProps<typeof ReplayPlayer>['editLink'];
  /** Where to go after it. Shown once the result is. */
  next?: ReactNode;
  /** Where to open it. Without it, that's shortly before the first hit, or the start if it's hidden. */
  start?: Place | undefined;
  /** Called with each turn that it comes to, so that it can be opened there again. */
  onTurn?: ((place: Place) => void) | undefined;
  /** Whether the result and everything else that is still to come stay a secret until they're shown. */
  isHidden?: boolean;
  /** Called when that is over. */
  onReveal?: (() => void) | undefined;
  /** Whether it plays at once, unless the player asked for less motion. */
  startsItself?: boolean;
}

/** Where a replay is, and the last turn that has been shown. */
export interface Place {
  turn: number;
  seen: number;
}

type Watching =
  'kind' | 'start' | 'onTurn' | 'editLink' | 'next' | 'isHidden' | 'onReveal' | 'startsItself';
type LoadedProps = Pick<Props, Watching> & {
  replay: CheckedReplay;
  cast: Cast;
};

function Loaded({
  replay,
  start,
  onTurn,
  isHidden = false,
  onReveal,
  startsItself = false,
  ...about
}: LoadedProps) {
  const [playback] = useState(() => {
    const { log } = replay;
    const opened = new Playback(log.turns.length, window, {
      paces: pacesOf(log),
      isSteady: steadySetting.choice,
      isHidden,
      seen: start?.seen,
    });
    opened.goTo(start?.turn ?? (isHidden ? 0 : openingTurn(log)));
    return opened;
  });
  const report = useEffectEvent(() => onTurn?.({ turn: playback.turn, seen: playback.seen }));
  const reportReveal = useEffectEvent(() => onReveal?.());
  useEffect(() => {
    let wasHidden = playback.isHidden;
    const stop = playback.subscribe(() => {
      report();
      if (wasHidden && !playback.isHidden) reportReveal();
      wasHidden = playback.isHidden;
    });
    return () => {
      stop();
      playback.pause();
    };
  }, [playback]);
  useEffect(() => {
    if (!startsItself || prefersReducedMotion()) return;
    // After the start has been on the screen, and only if the player hasn't done anything yet.
    const frame = requestAnimationFrame(() => {
      if (playback.turn === 0) playback.play();
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [playback, startsItself]);
  return <ReplayPlayer {...{ replay, playback, ...about }} />;
}

/**
 * Shows a match, or says why it can't. It fills its place's height. Give each match a `key` of its
 * own, so that another one starts from the beginning. It has to be inside a router, for “Edit line N”.
 */
export function Replay({ log, cast, traces, script, ...watching }: Props) {
  const [{ replay, problem }] = useState(() => openReplay(log, { cast, traces, script }));
  return (
    <>
      {problem !== null && <Notice message={problem} />}
      {replay && <Loaded {...{ replay, cast, ...watching }} />}
    </>
  );
}
