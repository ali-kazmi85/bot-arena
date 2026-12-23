import type { BotId } from '@bot-arena/contracts';
import { useEffect, useState } from 'react';
import { Notice } from '../ui/Notice.tsx';
import type { Cast } from './cast.ts';
import { Playback } from './playback.ts';
import { openReplay, type Replay as CheckedReplay } from './openReplay.ts';
import { ReplayPlayer } from './ReplayPlayer.tsx';

interface Props {
  /** Checked here, so they can come from anywhere. Only their first values are used. */
  log: unknown;
  /** Only the traces that this viewer may see. */
  traces?: Partial<Record<BotId, unknown>>;
  cast: Cast;
}

function Loaded({ replay, cast }: { replay: CheckedReplay; cast: Cast }) {
  const [playback] = useState(() => new Playback(replay.log.turns.length, window));
  useEffect(
    () => () => {
      playback.pause();
    },
    [playback],
  );
  return <ReplayPlayer replay={replay} playback={playback} cast={cast} />;
}

/**
 * Shows a match, or says why it can't. It fills its place's height. Give each match a `key` of its
 * own, so that another one starts from the beginning.
 */
export function Replay({ log, traces, cast }: Props) {
  const [{ replay, problem }] = useState(() => openReplay(log, traces));
  return (
    <>
      {problem !== null && <Notice message={problem} />}
      {replay && <Loaded replay={replay} cast={cast} />}
    </>
  );
}
