import { useEffectEvent, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { BotName } from '../BotName.tsx';
import { describeState, isTriangle } from '../cast.ts';
import { MAPS } from '../maps.ts';
import { stateAt } from '../openReplay.ts';
import { turnView, type TurnView } from '../turnView.ts';
import { useReducedMotion } from '../useReducedMotion.ts';
import { phaseIn, type ViewerProps } from '../viewer.ts';
import { openArena } from './arena.ts';
import styles from './ArenaViewer.module.css';

export interface ArenaViewerProps extends ViewerProps {
  /** Called if the browser can't draw it (any more), so that something else has to take over. */
  onProblem: (problem: 'unavailable' | 'lost') => void;
}

/** The 3D arena, from the fixed camera. It draws without React, which would cost time on every frame. */
export function ArenaViewer({ replay, playback, cast, showSensors, onProblem }: ArenaViewerProps) {
  const turn = useSyncExternalStore(playback.subscribe, () => playback.turn);
  const isStill = useReducedMotion();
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
    let view: TurnView | null = null;
    let last = '';
    const draw = () => {
      const phase = phaseIn(playback, isStill);
      const { turn: now } = playback;
      // Nothing moves at the end of a turn, or when only the speed is changed.
      const moment = [now, phase.act, phase.move, phase.rise, phase.hasArrived].join();
      if (moment === last) return;
      if (!view || !last.startsWith(`${now},`)) {
        const { sensors, ...seen } = turnView(replay, now);
        view = { ...seen, sensors: showSensors ? sensors : [] };
      }
      last = moment;
      try {
        arena.current?.show(view, phase);
      } catch {
        report('lost');
      }
    };
    draw();
    return playback.subscribe(draw);
  }, [replay, playback, isStill, showSensors, map, yellow]);

  return (
    <div
      className={styles.stage}
      ref={stage}
      role="img"
      aria-label={describeState(cast, stateAt(replay.log, turn))}
    >
      <BotName cast={cast} bot="A" ref={nameA} />
      <BotName cast={cast} bot="B" ref={nameB} />
    </div>
  );
}
