import {
  arena1,
  GRID_SIZE,
  MAX_HEALTH,
  type ArenaMap,
  type BotId,
  type Cell,
  type EventLog,
} from '@bot-arena/contracts';
import { memo, useMemo, useSyncExternalStore } from 'react';
import { describeState, isTriangle, labelOf } from './cast.ts';
import { EffectShape, SensorShape } from './Effects.tsx';
import styles from './GridViewer.module.css';
import { angleOf, STEP } from './grid.ts';
import { botIn, otherBot, turnView, type TurnView } from './turnView.ts';
import { useReducedMotion } from './useReducedMotion.ts';
import { phaseOf, type Phase, type ViewerProps } from './viewer.ts';

const MAPS: Record<EventLog['mapId'], ArenaMap> = { 'arena-1': arena1 };
const LINES = Array.from({ length: GRID_SIZE - 1 }, (_, index) => index + 1)
  .map((n) => `M${n} 0V${GRID_SIZE}M0 ${n}H${GRID_SIZE}`)
  .join('');
const VIEW_BOX = `0 0 ${GRID_SIZE} ${GRID_SIZE}`;
/** How far a bot leans towards a cell that it can't enter. */
const LEAN = 0.1;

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

/** Where a bot is drawn: from its logged place before the turn to the one after it. */
function placeOf({ before, after, effects }: TurnView, bot: BotId, { move }: Phase) {
  const [from, to] = [botIn(before, bot), botIn(after, bot)];
  // The short way round.
  const turned = ((angleOf(to.facing) - angleOf(from.facing) + 540) % 360) - 180;
  const failed = effects.some(({ type, bot: id }) => type === 'move-failed' && id === bot);
  const lean = failed && move < 1 ? LEAN * Math.sin(Math.PI * move) : 0;
  const step = STEP[from.facing];
  return {
    x: to.x - (to.x - from.x) * (1 - move) + step.x * lean,
    y: to.y - (to.y - from.y) * (1 - move) + step.y * lean,
    angle: angleOf(to.facing) - turned * (1 - move),
  };
}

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
  label: string;
  health: number;
  triangle: boolean;
  isAbove: boolean;
  x: number;
  /** The row that it's above or below. */
  y: number;
}

/** A bot's name and health. It shifts towards the middle, so that it never leaves the grid. */
function Tag({ label, health, triangle, isAbove, x, y }: TagProps) {
  const across = `${(x / (GRID_SIZE - 1)) * 100}%`;
  const down = (cells: number) => `${(cells / GRID_SIZE) * 100}%`;
  return (
    <div
      className={`${styles.tag} ${triangle ? styles.you : styles.opponent}`}
      style={{
        left: across,
        transform: `translateX(-${across})`,
        ...(isAbove ? { bottom: down(GRID_SIZE - y) } : { top: down(y + 1) }),
      }}
    >
      <bdi>{label}</bdi>
      <span className={styles.pips}>
        {Array.from({ length: MAX_HEALTH }, (_, index) => (
          <span key={index} className={index < health ? styles.full : undefined} />
        ))}
      </span>
    </div>
  );
}

/** The plain grid, seen from above with north at the top. */
export function GridViewer({ replay, playback, cast, showSensors }: ViewerProps) {
  const turn = useSyncExternalStore(playback.subscribe, () => playback.turn);
  const isStill = useReducedMotion();
  const progress = useSyncExternalStore(playback.subscribe, () =>
    isStill ? 1 : playback.progress,
  );
  const view = useMemo(() => turnView(replay, turn), [replay, turn]);
  const phase = phaseOf(progress);
  const { before, after, effects, sensors } = view;
  const { pickups } = phase.hasArrived ? after : before;

  const bots = after.bots.map(({ id, x, y }) => {
    const other = botIn(after, otherBot(id));
    // Away from the other bot and its name, and past any energy next to the bot.
    const isAbove = y < other.y || (y === other.y && id === 'A');
    const away = isAbove ? -1 : 1;
    let skipped = 0;
    const isEnergy = (row: number) => pickups.some((cell) => cell.x === x && cell.y === row);
    while (isEnergy(y + skipped + away)) skipped += away;
    const takes = effects.some(({ type, bot }) => type === 'pickup' && bot === id);
    const isUpToDate = takes ? phase.hasArrived : phase.hasActed;
    return {
      id,
      ...placeOf(view, id, phase),
      health: botIn(isUpToDate ? after : before, id).health,
      triangle: isTriangle(cast, id),
      isAbove,
      skipped,
    };
  });

  return (
    <div className={styles.stage}>
      <div className={styles.arena} role="img" aria-label={describeState(cast, after)}>
        <svg viewBox={VIEW_BOX}>
          <Floor map={MAPS[replay.log.mapId]} />
          {showSensors &&
            sensors.map((effect, index) => (
              <SensorShape key={index} effect={effect} phase={phase} />
            ))}
          {bots.map(({ id, x, y, angle, triangle, health }) => (
            <g key={id} data-part={`bot-${id}`} transform={`${middle({ x, y })} rotate(${angle})`}>
              <BotShape triangle={triangle} destroyed={health === 0} />
            </g>
          ))}
          {effects.map((effect, index) => {
            const { x, y } = placeOf(view, effect.bot, phase);
            const by = effect.type === 'hit' ? effect.by : effect.bot;
            return (
              <EffectShape
                key={`${turn} ${index}`}
                effect={effect}
                phase={phase}
                at={{ x, y }}
                triangle={isTriangle(cast, by)}
                // Two beams on one line would hide each other.
                beside={effects.filter(({ type }) => type === 'shot').length > 1}
              />
            );
          })}
        </svg>
        {bots.map(({ id, x, y, health, triangle, isAbove, skipped }) => (
          <Tag
            key={id}
            label={labelOf(cast, id)}
            y={y + skipped}
            {...{ x, health, triangle, isAbove }}
          />
        ))}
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
