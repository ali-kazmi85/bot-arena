import {
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type PointerEvent,
} from 'react';
import { BotName } from '../BotName.tsx';
import type { CameraModel } from '../cameraModel.ts';
import { describeState, isTriangle } from '../cast.ts';
import { MAPS } from '../maps.ts';
import { stateAt } from '../openReplay.ts';
import { turnView, type TurnView } from '../turnView.ts';
import { useReducedMotion } from '../useReducedMotion.ts';
import { drawsSensors, phaseIn, type ViewerProps } from '../viewer.ts';
import { followedAt, openArena } from './arena.ts';
import styles from './ArenaViewer.module.css';
import { CameraSwitch } from './CameraSwitch.tsx';

export interface ArenaViewerProps extends ViewerProps {
  camera: CameraModel;
  /** Called if the browser can't draw it (any more), so that something else has to take over. */
  onProblem: (problem: 'unavailable' | 'lost') => void;
}

/** How far the orbit camera goes for each pixel that the pointer is dragged, in radians. */
const DRAG = 0.008;

/** The 3D arena. It draws without React, which would cost time on every frame. */
export function ArenaViewer({
  replay,
  playback,
  cast,
  showSensors,
  camera,
  onProblem,
}: ArenaViewerProps) {
  const cameraName = useSyncExternalStore(camera.subscribe, () => camera.name);
  const isStill = useReducedMotion();
  /** The turn that has come to its end on the screen. */
  const shown = useSyncExternalStore(playback.subscribe, () =>
    isStill ? playback.turn : playback.shown,
  );
  const stage = useRef<HTMLDivElement>(null);
  const [nameA, nameB] = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)];
  /** Where the pointer was last, while it's dragged. */
  const dragged = useRef({ x: 0, y: 0 });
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
        log: replay.log,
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
  }, [replay.log, map, yellow, nameA, nameB]);

  // Whichever way it closes, the next arena opens with the overhead camera.
  useLayoutEffect(
    () => () => {
      camera.choose('overhead');
    },
    [camera],
  );

  useLayoutEffect(() => {
    let view: TurnView | null = null;
    let last = '';
    const draw = () => {
      const phase = phaseIn(playback, isStill);
      const { turn: now } = playback;
      const hasSensors = drawsSensors(playback, showSensors);
      if (!view || !last.startsWith(`${now},${hasSensors},`)) {
        const { sensors, ...seen } = turnView(replay, now);
        view = { ...seen, sensors: hasSensors ? sensors : [] };
      }
      const { name, angle } = camera;
      // With less motion, a turn is over as soon as it starts, for the camera too.
      const progress = isStill ? 1 : playback.progress;
      const follow = name === 'follow' ? ({ bot: yellow, progress } as const) : null;
      const place = follow && followedAt(view, follow);
      // Nothing moves at the end of a turn, or when only the speed is changed.
      const moment = [
        ...[now, hasSensors, phase.act, phase.move, phase.rise, phase.hasArrived],
        ...[name, angle.turn, angle.tilt, place?.x, place?.y],
      ].join();
      if (moment === last) return;
      last = moment;
      try {
        arena.current?.show(now, view, phase, { angle, isOrbit: name === 'orbit', follow });
      } catch {
        report('lost');
      }
    };
    draw();
    const stops = [playback.subscribe(draw), camera.subscribe(draw)];
    return () => {
      for (const stop of stops) stop();
    };
  }, [replay, playback, camera, isStill, showSensors, map, yellow]);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (camera.name !== 'orbit' || !event.isPrimary || event.button !== 0) return;
    // Goes on outside the arena and the window. The browser ends it on its own.
    event.currentTarget.setPointerCapture(event.pointerId);
    dragged.current = { x: event.clientX, y: event.clientY };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const last = dragged.current;
    dragged.current = { x: event.clientX, y: event.clientY };
    // The arena turns with the pointer, so the camera goes the other way.
    camera.orbit((last.x - event.clientX) * DRAG, (event.clientY - last.y) * DRAG);
  };

  return (
    <div className={`${styles.place} ${cameraName === 'overhead' ? styles.overhead : ''}`}>
      <CameraSwitch {...{ camera, cast }} />
      <div
        className={`${styles.stage} ${cameraName === 'orbit' ? styles.orbit : ''}`}
        ref={stage}
        role="img"
        // Not where the bots will be at the end of this turn, while that can't be seen yet.
        aria-label={describeState(cast, stateAt(replay.log, shown))}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
      >
        <BotName cast={cast} bot="A" ref={nameA} />
        <BotName cast={cast} bot="B" ref={nameB} />
      </div>
    </div>
  );
}
