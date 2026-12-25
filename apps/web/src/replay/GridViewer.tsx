import { GRID_SIZE, type ArenaMap, type BotId, type Cell } from '@bot-arena/contracts';
import { memo, useMemo, useSyncExternalStore } from 'react';
import { BotName } from './BotName.tsx';
import { describeState, isTriangle, type Cast } from './cast.ts';
import { EffectShape, SensorShape } from './Effects.tsx';
import styles from './GridViewer.module.css';
import { MAPS } from './maps.ts';
import { stateAt } from './openReplay.ts';
import { pictureOf } from './picture.ts';
import { botIn, otherBot, turnView } from './turnView.ts';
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

interface TagProps {
  cast: Cast;
  bot: BotId;
  isAbove: boolean;
  x: number;
  /** The row that it's above or below. */
  y: number;
}

/** A bot's name. It shifts towards the middle, so that it never leaves the grid. */
function Tag({ cast, bot, isAbove, x, y }: TagProps) {
  const across = `${(x / (GRID_SIZE - 1)) * 100}%`;
  const down = (cells: number) => `${(cells / GRID_SIZE) * 100}%`;
  return (
    <BotName
      {...{ cast, bot }}
      style={{
        left: across,
        transform: `translateX(-${across})`,
        ...(isAbove ? { bottom: down(GRID_SIZE - y) } : { top: down(y + 1) }),
      }}
    />
  );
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
  const { after } = view;
  const { bots, pickups, effects, sensors } = pictureOf(
    view,
    phaseOf(progress, playback.turnSpeed),
  );
  const isYellow = (bot: BotId) => isTriangle(cast, bot);

  const names = after.bots.map(({ id, x, y }) => {
    const other = botIn(after, otherBot(id));
    // Away from the other bot and its name, and past any energy next to the bot.
    const isAbove = y < other.y || (y === other.y && id === 'A');
    const away = isAbove ? -1 : 1;
    let skipped = 0;
    const isEnergy = (row: number) => pickups.some((cell) => cell.x === x && cell.y === row);
    while (isEnergy(y + skipped + away)) skipped += away;
    return { id, isAbove, skipped };
  });

  return (
    <div className={styles.stage}>
      <div
        className={styles.arena}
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
          {effects.map((effect, index) => (
            <EffectShape key={`${turn} ${index}`} {...{ effect, isYellow }} />
          ))}
        </svg>
        {names.map(({ id, isAbove, skipped }) => {
          const { x, y } = botIn({ bots }, id);
          return <Tag key={id} bot={id} y={y + skipped} {...{ cast, x, isAbove }} />;
        })}
        {/* On top, because a name mustn't hide where the energy is. */}
        <svg className={styles.pickups} viewBox={VIEW_BOX}>
          {pickups.map((cell, index) => (
            <path
              key={index}
              className={styles.gem}
              data-part="pickup"
              transform={middle(cell)}
              d="M0 -.28L.28 0L0 .28L-.28 0z"
            />
          ))}
        </svg>
      </div>
    </div>
  );
}
