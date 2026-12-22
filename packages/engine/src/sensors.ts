import type { ArenaMap, Cell, RadarResult, ScanResult } from '@bot-arena/contracts';
import { lineOfFire, sameCell, STEPS } from './grid.ts';
import type { Pose } from './grid.ts';

/** What one bot's sensors work from: the state at the start of the turn. */
export interface View {
  map: ArenaMap;
  bot: Pose;
  enemy: Cell;
  pickups: readonly Cell[];
}

/** What a scan returns, and the cell where it stopped. */
export function scan({ map, bot, enemy, pickups }: View): { result: ScanResult } & Cell {
  const cells = lineOfFire(map, bot);
  const target = cells.find((cell) => sameCell(cell, enemy));
  if (target) return { result: 'enemy', ...target };
  const last = cells.at(-1);
  if (!last) return { result: 'wall', x: bot.x, y: bot.y };
  const nearest = cells.find((cell) => pickups.some((pickup) => sameCell(pickup, cell)));
  if (nearest) return { result: 'energy', ...nearest };
  return { result: 'empty', ...last };
}

/** The enemy's rough direction: the longer axis, or the one the bot faces along on a tie. */
export function radar({ bot, enemy }: View): RadarResult {
  const step = STEPS[bot.facing];
  const east = enemy.x - bot.x;
  const south = enemy.y - bot.y;
  // The same distance, measured along the bot's facing and to its right.
  const ahead = east * step.x + south * step.y;
  const right = south * step.x - east * step.y;
  if (Math.abs(ahead) >= Math.abs(right)) return ahead >= 0 ? 'ahead' : 'behind';
  return right > 0 ? 'right' : 'left';
}
