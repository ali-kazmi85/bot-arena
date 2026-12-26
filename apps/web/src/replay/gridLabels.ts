import type { Cell, EventLog } from '@bot-arena/contracts';
import type { Box, Situation, Size } from './labels.ts';
import { stateAt } from './openReplay.ts';

/**
 * How far the rays of a hit go to each side of a bot's middle, in cells. A name leaves them their
 * room at any time. Otherwise it would move for a hit, even before that is told. The energy that
 * rises beside a bot which has just taken it fits in there too.
 */
const RAYS = 0.73;
const around = (reach: number): Box => ({ left: -reach, top: -reach, right: reach, bottom: reach });
const BOT = around(RAYS);
const ENERGY = around(0.3);

/** What the 2D grid has room for, in pixels from the grid's top left. */
export interface GridRoom {
  cell: number;
  stage: Box;
  names: readonly [Size, Size];
}

/** What names have to stay clear of after a turn, on the 2D grid. */
export function gridSituation(log: EventLog, turn: number, { cell, stage }: GridRoom): Situation {
  const { bots, pickups } = stateAt(log, turn);
  const boxOf = ({ x, y }: Cell, { left, top, right, bottom }: Box): Box => ({
    left: (x + 0.5 + left) * cell,
    top: (y + 0.5 + top) * cell,
    right: (x + 0.5 + right) * cell,
    bottom: (y + 0.5 + bottom) * cell,
  });
  return {
    bots: [boxOf(bots[0], BOT), boxOf(bots[1], BOT)],
    energy: pickups.map((pickup) => boxOf(pickup, ENERGY)),
    stage,
  };
}
