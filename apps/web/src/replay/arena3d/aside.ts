import type { Cell } from '@bot-arena/contracts';
import { Vector3, type Quaternion } from 'three';

/** From the middle of one bot's health to the other's arrow beside it, at least, in cells. */
const CLEAR = 0.74;
/** Diagonal neighbours, and any bots further apart, never have one over the other. */
const [NEXT_TO, APART] = [1, 1.4];

/** How far to the right of a bot something about it is drawn, in cells, from the bot's middle. */
export interface Aside {
  health: number;
  /** On which side of the bot energy that it takes rises. */
  energy: 1 | -1;
}

/** Where everything is at the overhead angle, which was made for it. */
export const NOT_ASIDE: Aside = { health: 0, energy: 1 };

/**
 * From most angles a bot can be right behind the other one. The health of the one in front then
 * makes way, so that it doesn't hide the arrow behind it, and energy rises on the free side.
 */
export function asideOf(bot: Cell, other: Cell, toCamera: Quaternion): Aside {
  const right = new Vector3(1, 0, 0).applyQuaternion(toCamera);
  const [x, y] = [other.x - bot.x, other.y - bot.y];
  const across = x * right.x + y * right.z;
  const isBehind = x * right.z - y * right.x > 0;
  // One side for bots exactly in line, whatever the rounding says.
  const side = across > -1e-6 ? 1 : -1;
  const near = Math.min(Math.max((APART - Math.hypot(x, y)) / (APART - NEXT_TO), 0), 1);
  const way = isBehind ? Math.max(CLEAR - Math.abs(across), 0) * near : 0;
  return { health: way === 0 ? 0 : -side * way, energy: side === 1 ? -1 : 1 };
}
