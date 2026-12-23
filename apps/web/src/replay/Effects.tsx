import type { Cell } from '@bot-arena/contracts';
import styles from './Effects.module.css';
import { angleOf, STEP } from './grid.ts';
import type { Effect, SensorEffect } from './turnView.ts';
import type { Phase } from './viewer.ts';

/*
 * The effects of docs/design/08-design-system.png, in cells. Each has a shape of its own, so that
 * a still, gray picture can be read too.
 */

const middle = ({ x, y }: Cell) => `translate(${x + 0.5} ${y + 0.5})`;
/** From the middle of a bot to its edge. */
const EDGE = 0.34;
const RAYS = Array.from({ length: 8 }, (_, index) => index * 45);

/** An arc around the front, `radius` from the middle. */
function arc(radius: number) {
  const [x, y] = [radius * Math.sin(Math.PI / 5), -radius * Math.cos(Math.PI / 5)];
  return `M${-x} ${y}A${radius} ${radius} 0 0 1 ${x} ${y}`;
}
const ARCS = [0.62, 0.95, 1.28].map(arc);

/** `act` shared out over some parts that appear one after another. */
const hasCome = (index: number, count: number, { act }: Phase) => act * count >= index + 1;

export function SensorShape({ effect, phase }: { effect: SensorEffect; phase: Phase }) {
  if (effect.type === 'scan') {
    return (
      <g className={styles.scan} data-part="scan">
        {effect.cells.map(
          ({ x, y }, index) =>
            hasCome(index, effect.cells.length, phase) && (
              <rect key={index} x={x + 0.1} y={y + 0.1} width=".8" height=".8" />
            ),
        )}
      </g>
    );
  }
  return (
    <g
      className={styles.radar}
      data-part="radar"
      transform={`${middle(effect.from)} rotate(${angleOf(effect.side)})`}
    >
      {ARCS.map((d, index) => hasCome(index, ARCS.length, phase) && <path key={d} d={d} />)}
    </g>
  );
}

interface Props {
  effect: Effect;
  phase: Phase;
  /** Where the effect's bot is drawn now. */
  at: Cell;
  /** Whether the bot that did it is the yellow triangle. */
  triangle: boolean;
  /** Whether to draw a shot a little to the shooter's right. */
  beside: boolean;
}

export function EffectShape({ effect, phase, at, triangle, beside }: Props) {
  const tone = triangle ? styles.you : styles.opponent;
  switch (effect.type) {
    case 'shot': {
      const { from, to, facing, isHit } = effect;
      const step = STEP[facing];
      const far = Math.abs(to.x - from.x) + Math.abs(to.y - from.y);
      // Up to the bot that it hit, or to the far side of the last cell.
      const length = (far + (isHit ? -EDGE : 0.5) - EDGE) * phase.act;
      const aside = beside ? 0.09 : 0;
      const x = from.x + 0.5 + step.x * EDGE - step.y * aside;
      const y = from.y + 0.5 + step.y * EDGE + step.x * aside;
      const d = `M${x} ${y}l${step.x * length} ${step.y * length}`;
      return (
        <g className={tone} data-part="shot">
          <path className={styles.beam} d={d} />
          <path className={styles.core} d={d} />
        </g>
      );
    }
    case 'hit':
      return (
        <g className={`${styles.burst} ${tone}`} data-part="hit" transform={middle(at)}>
          {phase.act === 1 &&
            RAYS.map((angle) => (
              <path key={angle} d="M0 -.46V-.68" transform={`rotate(${angle})`} />
            ))}
        </g>
      );
    case 'move-failed': {
      const { x, y } = STEP[effect.facing];
      // It stays at the edge of the cell while the bot leans towards it.
      const cell = { x: Math.round(at.x), y: Math.round(at.y) };
      return (
        <path
          className={styles.bar}
          data-part="move-failed"
          transform={`${middle({ x: cell.x + x * 0.43, y: cell.y + y * 0.43 })} rotate(${angleOf(effect.facing)})`}
          d="M-.46 0H.46"
        />
      );
    }
    case 'pickup':
      return (
        phase.rise > 0 && (
          <g
            className={styles.pickup}
            data-part="energy"
            transform={middle({
              x: effect.cell.x + 0.52,
              y: effect.cell.y + 0.3 * (1 - phase.rise),
            })}
          >
            <path className={styles.gem} d="M0 -.54L.24 -.3L0 -.06L-.24 -.3z" />
            <path className={styles.arrow} d="M0 .44V.04M-.13 .17L0 .04L.13 .17" />
          </g>
        )
      );
  }
}
