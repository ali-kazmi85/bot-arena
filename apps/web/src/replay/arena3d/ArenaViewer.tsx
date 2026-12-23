import { useEffectEvent, useLayoutEffect, useMemo, useRef } from 'react';
import { BotName } from '../BotName.tsx';
import { describeState, isTriangle } from '../cast.ts';
import { MAPS } from '../maps.ts';
import { useTurn } from '../useTurn.ts';
import { healthAt, type ViewerProps } from '../viewer.ts';
import { openArena } from './arena.ts';
import styles from './ArenaViewer.module.css';

export interface ArenaViewerProps extends Omit<ViewerProps, 'showSensors'> {
  /** Called if the browser can't draw it (any more), so that something else has to take over. */
  onProblem: (problem: 'unavailable' | 'lost') => void;
}

/**
 * The 3D arena, from the fixed camera. Until #24, bots jump from cell to cell, and shots, sensors
 * and other effects aren't drawn.
 */
export function ArenaViewer({ replay, playback, cast, onProblem }: ArenaViewerProps) {
  const { view, hasActed, hasArrived } = useTurn(replay, playback);
  const state = useMemo(() => {
    const { bots, pickups } = hasArrived ? view.after : view.before;
    const [a, b] = bots;
    const healthOf = (id: 'A' | 'B') => healthAt(view, id, { hasActed, hasArrived });
    return {
      bots: [
        { ...a, health: healthOf('A') },
        { ...b, health: healthOf('B') },
      ] satisfies typeof bots,
      pickups,
    };
  }, [view, hasActed, hasArrived]);

  const stage = useRef<HTMLDivElement>(null);
  const [nameA, nameB] = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)];
  const arena = useRef<ReturnType<typeof openArena>>(null);
  const report = useEffectEvent(onProblem);
  const map = MAPS[replay.log.mapId];
  const yellow = isTriangle(cast, 'A') ? 'A' : 'B';

  useLayoutEffect(() => {
    if (!stage.current || !nameA.current || !nameB.current) return;
    try {
      arena.current = openArena({
        host: stage.current,
        names: [nameA.current, nameB.current],
        map,
        yellow,
        onLost: () => {
          report('lost');
        },
      });
    } catch {
      report('unavailable');
    }
    return () => {
      arena.current?.close();
      arena.current = null;
    };
  }, [map, yellow, nameA, nameB]);

  useLayoutEffect(() => {
    try {
      arena.current?.show(state);
    } catch {
      report('lost');
    }
  }, [state, map, yellow]);

  return (
    <div
      className={styles.stage}
      ref={stage}
      role="img"
      aria-label={describeState(cast, view.after)}
    >
      <BotName cast={cast} bot="A" ref={nameA} />
      <BotName cast={cast} bot="B" ref={nameB} />
    </div>
  );
}
