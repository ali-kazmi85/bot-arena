import { GRID_SIZE, MAX_HEALTH, type ArenaMap, type BotId, type Cell } from '@bot-arena/contracts';
import { memo, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { BotName } from './BotName.tsx';
import { describeState, isTriangle } from './cast.ts';
import { EffectShape, SensorShape } from './Effects.tsx';
import { gridSituation, type GridRoom } from './gridLabels.ts';
import styles from './GridViewer.module.css';
import { between, placeNames } from './labels.ts';
import { MAPS } from './maps.ts';
import { stateAt } from './openReplay.ts';
import { pictureOf } from './picture.ts';
import { turnView } from './turnView.ts';
import { useReducedMotion } from './useReducedMotion.ts';
import { drawsSensors, phaseOf, type ViewerProps } from './viewer.ts';

const LINES = Array.from({ length: GRID_SIZE - 1 }, (_, index) => index + 1)
  .map((n) => `M${n} 0V${GRID_SIZE}M0 ${n}H${GRID_SIZE}`)
  .join('');
const VIEW_BOX = `0 0 ${GRID_SIZE} ${GRID_SIZE}`;

const middle = ({ x, y }: Cell) => `translate(${x + 0.5} ${y + 0.5})`;

const Floor = memo(function Floor({ map }: { map: ArenaMap }) {
  return (
    <>
      <rect className={styles.floor} data-part="floor" width={GRID_SIZE} height={GRID_SIZE} />
      <path className={styles.lines} d={LINES} />
      {map.walls.map(({ x, y }) => (
        <rect key={`${x},${y}`} className={styles.wall} x={x + 0.06} y={y + 0.06} {...WALL_SIZE} />
      ))}
      <rect className={styles.border} width={GRID_SIZE} height={GRID_SIZE} />
    </>
  );
});
const WALL_SIZE = { width: 0.88, height: 0.88 };

/** Each path starts at the front, which points north before it's rotated. */
function BotShape({ triangle, destroyed }: { triangle: boolean; destroyed: boolean }) {
  return (
    <g className={triangle ? styles.you : styles.opponent} data-destroyed={destroyed || undefined}>
      {triangle ? (
        <path className={styles.body} data-part="front" d="M0 -.34L.3 .26H-.3z" />
      ) : (
        <>
          <rect className={styles.body} x="-.3" y="-.3" width=".6" height=".6" />
          <path className={styles.front} data-part="front" d="M0 -.19L.17 .02M0 -.19L-.17 .02" />
        </>
      )}
    </g>
  );
}

/** Three bars over a bot, inside its cell, where no other bot's name or body can be. */
function HealthBars({ bot, health, triangle }: { bot: BotId; health: number; triangle: boolean }) {
  return (
    <g className={triangle ? styles.you : styles.opponent} data-part={`bars-${bot}`}>
      <rect className={styles.plate} x="-.46" y="-.52" width=".92" height=".23" />
      {Array.from({ length: MAX_HEALTH }, (_, index) => (
        <rect
          key={index}
          className={index < health ? styles.full : styles.empty}
          {...{ x: -0.42 + index * 0.29, y: -0.48, width: 0.26, height: 0.15 }}
        />
      ))}
    </g>
  );
}

/** The room there is, kept up to date. `null` until it's measured, which is before anything shows. */
function useGridRoom() {
  const [room, setRoom] = useState<GridRoom | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const [nameA, nameB] = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)];
  useLayoutEffect(() => {
    const all = [stage.current, grid.current, nameA.current, nameB.current] as const;
    const [around, inner, first, second] = all;
    if (!around || !inner || !first || !second) return;
    const measure = () => {
      const [outer, box] = [around.getBoundingClientRect(), inner.getBoundingClientRect()];
      setRoom({
        cell: box.width / GRID_SIZE,
        stage: {
          left: outer.left - box.left,
          top: outer.top - box.top,
          right: outer.right - box.left,
          bottom: outer.bottom - box.top,
        },
        names: [
          { width: first.offsetWidth, height: first.offsetHeight },
          { width: second.offsetWidth, height: second.offsetHeight },
        ],
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    // A name's size changes when its font arrives.
    for (const element of [around, inner, first, second]) observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [nameA, nameB]);
  return { room, stage, grid, names: [nameA, nameB] as const };
}

/** The plain grid, seen from above with north at the top. */
export function GridViewer({ replay, playback, cast, showSensors }: ViewerProps) {
  const turn = useSyncExternalStore(playback.subscribe, () => playback.turn);
  const isStill = useReducedMotion();
  /** The turn that has come to its end on the screen. */
  const shown = useSyncExternalStore(playback.subscribe, () =>
    isStill ? playback.turn : playback.shown,
  );
  const progress = useSyncExternalStore(playback.subscribe, () =>
    isStill ? 1 : playback.progress,
  );
  const hasSensors = useSyncExternalStore(playback.subscribe, () =>
    drawsSensors(playback, showSensors),
  );
  const view = useMemo(() => turnView(replay, turn), [replay, turn]);
  const phase = phaseOf(progress, playback.turnSpeed);
  const { bots, pickups, effects, sensors } = pictureOf(view, phase);
  const isYellow = (bot: BotId) => isTriangle(cast, bot);

  const { log } = replay;
  const { room, stage, grid, names } = useGridRoom();
  const places = useMemo(
    () => room && placeNames((at) => gridSituation(log, at, room), room.names),
    [log, room],
  );
  const placeOf = (index: 0 | 1) => {
    if (!places) return { visibility: 'hidden' } as const;
    const [start, end] = [places.after(Math.max(turn - 1, 0)), places.after(turn)];
    const { left, top } = between(start[index], end[index], phase.move);
    return { transform: `translate(${left}px, ${top}px)` };
  };

  return (
    <div className={styles.stage} ref={stage}>
      <div
        className={styles.arena}
        ref={grid}
        role="img"
        // Not where the bots will be at the end of this turn, while that can't be seen yet.
        aria-label={describeState(cast, stateAt(replay.log, shown))}
      >
        <svg viewBox={VIEW_BOX}>
          <Floor map={MAPS[replay.log.mapId]} />
          {hasSensors &&
            sensors.map((effect, index) => <SensorShape key={index} effect={effect} />)}
          {bots.map(({ id, x, y, angle, health }) => (
            <g key={id} data-part={`bot-${id}`} transform={`${middle({ x, y })} rotate(${angle})`}>
              <BotShape triangle={isYellow(id)} destroyed={health === 0} />
            </g>
          ))}
          {pickups.map((cell, index) => (
            <path
              key={index}
              className={styles.gem}
              data-part="pickup"
              transform={middle(cell)}
              d="M0 -.28L.28 0L0 .28L-.28 0z"
            />
          ))}
          {effects.map((effect, index) => (
            <EffectShape key={`${turn} ${index}`} {...{ effect, isYellow }} />
          ))}
          {bots.map(({ id, x, y, health }) => (
            <g key={id} transform={middle({ x, y })}>
              <HealthBars bot={id} health={health} triangle={isYellow(id)} />
            </g>
          ))}
        </svg>
        {([0, 1] as const).map((index) => {
          const { id } = bots[index];
          return (
            <BotName key={id} ref={names[index]} bot={id} cast={cast} style={placeOf(index)} />
          );
        })}
      </div>
    </div>
  );
}
