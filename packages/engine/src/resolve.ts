import { MAX_HEALTH } from '@bot-arena/contracts';
import type { ArenaMap, Cell, MatchEvent, MatchState, MoveFailure } from '@bot-arena/contracts';
import { cellAhead, isWall, lineOfFire, sameCell, TURNS } from './grid.ts';
import type { Pose } from './grid.ts';
import type { Choice } from './interpreter.ts';

/** Runs `make` for each bot, bot A first. `own` and `other` are positions in `bots`. */
export const both = <T>(make: (own: 0 | 1, other: 0 | 1) => T): [T, T] => [make(0, 1), make(1, 0)];

/** The last cell a shot reaches, and whether that is the enemy's. */
function shotFrom(map: ArenaMap, bot: Pose, enemy: Cell): { cell: Cell; hit: boolean } {
  const cells = lineOfFire(map, bot);
  const hit = cells.some((cell) => sameCell(cell, enemy));
  return { cell: hit ? enemy : (cells.at(-1) ?? bot), hit };
}

/** One bot's side of the move step: its cell, and the one it tries to enter, if any. */
interface Attempt {
  from: Cell;
  to: Cell | null;
}

/** Why a bot can't make its move, or `null` if it can. The first reason that applies counts. */
function moveFailure(map: ArenaMap, to: Cell, from: Cell, other: Attempt): MoveFailure | null {
  if (isWall(map, to)) return 'wall';
  if (other.to && sameCell(to, other.to)) return 'same-cell';
  if (!sameCell(to, other.from)) return null;
  if (other.to && sameCell(other.to, from)) return 'swap';
  // The other bot is in the way unless it leaves, and now only a wall can stop it.
  return other.to && !isWall(map, other.to) ? null : 'occupied';
}

/**
 * Applies what both bots chose, step by step in the order of packages/contracts/RULES.md. It
 * returns the events and a new state, and leaves deciding whether the match is over to the caller.
 */
export function resolveTurn(
  map: ArenaMap,
  { bots: [a, b], pickups }: MatchState,
  choices: readonly [Choice, Choice],
): { events: MatchEvent[]; state: MatchState } {
  const events: MatchEvent[] = [];
  const bots: MatchState['bots'] = [{ ...a }, { ...b }];
  let left = pickups.map(({ x, y }) => ({ x, y }));

  // All shots land at once, so both are worked out before either bot loses health.
  const shots = both((own, other) =>
    choices[own].type === 'shoot' ? shotFrom(map, bots[own], bots[other]) : null,
  );
  both((own) => {
    const shot = shots[own];
    if (shot) events.push({ type: 'shot', bot: bots[own].id, x: shot.cell.x, y: shot.cell.y });
  });
  both((own, other) => {
    if (!shots[other]?.hit) return;
    const bot = bots[own];
    bot.health -= 1;
    events.push({ type: 'hit', bot: bot.id, health: bot.health });
  });

  // A bot destroyed by a shot does nothing else, but still occupies its cell.
  const acts = both((own) => (bots[own].health > 0 ? choices[own] : null));

  both((own) => {
    const act = acts[own];
    if (act?.type !== 'turn') return;
    const bot = bots[own];
    bot.facing = TURNS[act.direction][bot.facing];
    events.push({ type: 'turn', bot: bot.id, facing: bot.facing });
  });

  // Both moves are judged from where the bots stand before either one moves.
  const attempts = both((own): Attempt => {
    const { x, y } = bots[own];
    return { from: { x, y }, to: acts[own]?.type === 'move' ? cellAhead(bots[own]) : null };
  });
  const moved = both((own, other) => {
    const { from, to } = attempts[own];
    if (!to) return false;
    const bot = bots[own];
    const reason = moveFailure(map, to, from, attempts[other]);
    if (reason) {
      events.push({ type: 'move-failed', bot: bot.id, reason });
      return false;
    }
    bot.x = to.x;
    bot.y = to.y;
    events.push({ type: 'move', bot: bot.id, x: to.x, y: to.y });
    return true;
  });

  both((own) => {
    const bot = bots[own];
    if (!moved[own] || !left.some((pickup) => sameCell(pickup, bot))) return;
    left = left.filter((pickup) => !sameCell(pickup, bot));
    bot.health = Math.min(MAX_HEALTH, bot.health + 1);
    events.push({ type: 'pickup', bot: bot.id, x: bot.x, y: bot.y, health: bot.health });
  });

  both((own) => {
    const act = acts[own];
    if (act?.type === 'idle') events.push({ ...act, bot: bots[own].id });
  });

  return { events, state: { bots, pickups: left } };
}
