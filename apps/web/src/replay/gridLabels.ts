import type { Cell, EventLog } from '@bot-arena/contracts';
import type { Box, Situation, Size } from './labels.ts';
import { stateAt } from './openReplay.ts';

/**
 * How far the rays of a hit go from a bot's middle, in cells. A name leaves them their room at any
 * time. Otherwise it would move for a hit, even before that is told.
 */
const RAYS = 0.7;
const ENERGY: Box = { left: -0.3, top: -0.3, right: 0.3, bottom: 0.3 };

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
  const around = ({ x, y }: Cell) => ({
    x: (x + 0.5) * cell,
    y: (y + 0.5) * cell,
    reach: RAYS * cell,
    parts: [],
  });
  return {
    bots: [around(bots[0]), around(bots[1])],
    energy: pickups.map((pickup) => boxOf(pickup, ENERGY)),
    stage,
  };
}
