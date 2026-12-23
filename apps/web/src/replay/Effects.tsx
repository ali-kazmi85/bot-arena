import type { BotId, Cell } from '@bot-arena/contracts';
import styles from './Effects.module.css';
import { angleOf, STEP } from './grid.ts';
import { RADAR_RADII, RADAR_REACH, type DrawnEffect, type DrawnSensor } from './picture.ts';

/*
 * The effects of docs/design/08-design-system.png, in cells. Each has a shape of its own, so that
 * a still, gray picture can be read too.
 */

const middle = ({ x, y }: Cell) => `translate(${x + 0.5} ${y + 0.5})`;
const RAYS = Array.from({ length: 8 }, (_, index) => index * 45);

/** An arc around the front, `radius` from the middle. */
function arc(radius: number) {
  const [x, y] = [radius * Math.sin(RADAR_REACH), -radius * Math.cos(RADAR_REACH)];
  return `M${-x} ${y}A${radius} ${radius} 0 0 1 ${x} ${y}`;
}
const ARCS = RADAR_RADII.map(arc);

export function SensorShape({ effect }: { effect: DrawnSensor }) {
  if (effect.type === 'scan') {
    return (
      <g className={styles.scan} data-part="scan">
        {effect.cells.map(({ x, y }, index) => (
          <rect key={index} x={x + 0.1} y={y + 0.1} width=".8" height=".8" />
        ))}
      </g>
    );
  }
  return (
    <g
      className={styles.radar}
      data-part="radar"
      transform={`${middle(effect.from)} rotate(${angleOf(effect.side)})`}
    >
      {ARCS.slice(0, effect.count).map((d) => (
        <path key={d} d={d} />
      ))}
    </g>
  );
}

interface Props {
  effect: DrawnEffect;
  /** Whether the bot that did it is the yellow triangle. */
  isYellow: (bot: BotId) => boolean;
}

export function EffectShape({ effect, isYellow }: Props) {
  const toneOf = (bot: BotId) => (isYellow(bot) ? styles.you : styles.opponent);
  switch (effect.type) {
    case 'shot': {
      const { by, from, facing, length } = effect;
      const { x, y } = STEP[facing];
      const d = `M${from.x + 0.5} ${from.y + 0.5}l${x * length} ${y * length}`;
      return (
        <g className={toneOf(by)} data-part="shot">
          <path className={styles.beam} d={d} />
          <path className={styles.core} d={d} />
        </g>
      );
    }
    case 'hit':
      return (
        <g
          className={`${styles.burst} ${toneOf(effect.by)}`}
          data-part="hit"
          transform={middle(effect.at)}
        >
          {RAYS.map((angle) => (
            <path key={angle} d="M0 -.46V-.68" transform={`rotate(${angle})`} />
          ))}
        </g>
      );
    case 'move-failed':
      return (
        <path
          className={styles.bar}
          data-part="move-failed"
          transform={`${middle(effect.at)} rotate(${angleOf(effect.facing)})`}
          d="M-.46 0H.46"
        />
      );
    case 'pickup':
      return (
        <g
          className={styles.pickup}
          data-part="energy"
          transform={middle({
            x: effect.cell.x + 0.52,
            y: effect.cell.y + 0.3 * (1 - effect.rise),
          })}
        >
          <path className={styles.gem} d="M0 -.54L.24 -.3L0 -.06L-.24 -.3z" />
          <path className={styles.arrow} d="M0 .44V.04M-.13 .17L0 .04L.13 .17" />
        </g>
      );
  }
}
