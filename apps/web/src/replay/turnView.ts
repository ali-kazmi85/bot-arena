import {
  botIdSchema,
  type BotId,
  type Cell,
  type Facing,
  type MatchState,
  type RadarResult,
} from '@bot-arena/contracts';
import { cellsAhead, rotate } from './grid.ts';
import { stateAt, type Replay } from './openReplay.ts';

/** What the log says happened, with the cells and directions a viewer needs to draw it. */
export type Effect =
  /** From the shooter's cell to the last one the shot reached, which can be the same. */
  | { type: 'shot'; bot: BotId; from: Cell; to: Cell; facing: Facing; isHit: boolean }
  /** `bot` was hit, `by` the other one, and had this much `health` left. */
  | { type: 'hit'; bot: BotId; by: BotId; health: number }
  | { type: 'move-failed'; bot: BotId; facing: Facing }
  | { type: 'pickup'; bot: BotId; cell: Cell };

export type SensorEffect =
  | { type: 'scan'; bot: BotId; cells: Cell[] }
  /** `side` is the direction on the grid that the enemy was in, seen from `from`. */
  | { type: 'radar'; bot: BotId; from: Cell; side: Facing };

/** One turn, for any viewer. Everything in it is read from the log and the traces. */
export interface TurnView {
  before: MatchState;
  after: MatchState;
  effects: Effect[];
  /** Only for bots whose trace was provided. Scripts read the state from `before`. */
  sensors: SensorEffect[];
}

type Match = Pick<Replay, 'log' | 'traces'>;

export const otherBot = (bot: BotId): BotId => (bot === 'A' ? 'B' : 'A');
/** One of the two bots, from a state or from anything else that lists both in order. */
export const botIn = <A, B>({ bots }: { bots: readonly [A, B] }, id: BotId): A | B =>
  bots[id === 'A' ? 0 : 1];

const QUARTERS: Record<RadarResult, number> = { ahead: 0, right: 1, behind: 2, left: 3 };

function sensorsOf({ traces }: Match, turn: number, before: MatchState): SensorEffect[] {
  // A script often asks the same thing several times in a turn. That is still one effect.
  const found = new Map<string, SensorEffect>();
  for (const bot of botIdSchema.options) {
    const from = botIn(before, bot);
    for (const step of traces[bot]?.turns[turn - 1]?.steps ?? []) {
      if (!('sensor' in step)) continue;
      if (step.sensor === 'radar') {
        const side = rotate(from.facing, QUARTERS[step.result]);
        found.set(`${bot} radar ${side}`, { type: 'radar', bot, from, side });
        continue;
      }
      const cells = cellsAhead(from, from.facing, step) ?? [];
      // As in the design, the enemy's own cell stays unlit.
      if (step.result === 'enemy') cells.pop();
      if (cells.length) found.set(`${bot} scan ${step.x},${step.y}`, { type: 'scan', bot, cells });
    }
  }
  return [...found.values()];
}

/** What to draw for a turn. Turn 0 is the start, where nothing has happened yet. */
export function turnView(replay: Match, turn: number): TurnView {
  const after = stateAt(replay.log, turn);
  if (turn === 0) return { before: after, after, effects: [], sensors: [] };
  const before = stateAt(replay.log, turn - 1);
  const events = replay.log.turns[turn - 1]?.events ?? [];
  const effects = events.flatMap((event): Effect[] => {
    switch (event.type) {
      case 'shot': {
        const { x, y, facing } = botIn(before, event.bot);
        const isHit = events.some((other) => other.type === 'hit' && other.bot !== event.bot);
        const to = { x: event.x, y: event.y };
        return [{ type: 'shot', bot: event.bot, from: { x, y }, to, facing, isHit }];
      }
      case 'hit':
        return [{ type: 'hit', bot: event.bot, by: otherBot(event.bot), health: event.health }];
      case 'move-failed':
        return [{ type: 'move-failed', bot: event.bot, facing: botIn(before, event.bot).facing }];
      case 'pickup':
        return [{ type: 'pickup', bot: event.bot, cell: { x: event.x, y: event.y } }];
      case 'turn':
      case 'move':
      case 'idle':
      case 'match-end':
        return [];
    }
  });
  return { before, after, effects, sensors: sensorsOf(replay, turn, before) };
}
