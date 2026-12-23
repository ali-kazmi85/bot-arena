import { useMemo, useSyncExternalStore } from 'react';
import type { Playback } from './playback.ts';
import type { Replay } from './openReplay.ts';
import { turnView } from './turnView.ts';
import { useReducedMotion } from './useReducedMotion.ts';
import { phaseOf } from './viewer.ts';

/**
 * The turn on the screen and how far it has come, for what changes a few times in a turn and not on
 * every frame. With reduced motion, a turn is over as soon as it starts.
 */
export function useTurn(replay: Replay, playback: Playback) {
  const turn = useSyncExternalStore(playback.subscribe, () => playback.turn);
  const isStill = useReducedMotion();
  const phase = () => phaseOf(isStill ? 1 : playback.progress);
  const hasActed = useSyncExternalStore(playback.subscribe, () => phase().hasActed);
  const hasArrived = useSyncExternalStore(playback.subscribe, () => phase().hasArrived);
  const view = useMemo(() => turnView(replay, turn), [replay, turn]);
  return { view, hasActed, hasArrived };
}
