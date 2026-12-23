import type { BotId, Cell, Facing } from '@bot-arena/contracts';
import { angleOf, STEP } from './grid.ts';
import { botIn, type Effect, type SensorEffect, type TurnView } from './turnView.ts';
import { healthAt, type Phase } from './viewer.ts';

/*
 * What there is to see at one moment of a turn, and where. Both viewers draw this, so that they
 * can't disagree. Places are in cells, and a whole number is the middle of one.
 */

export interface DrawnBot extends Cell {
  id: BotId;
  /** Degrees clockwise from north. */
  angle: number;
  health: number;
}

export type DrawnEffect =
  /** `by` is the bot that fired. `length` is from its edge to where the beam has come. */
  | { type: 'shot'; by: BotId; from: Cell; facing: Facing; length: number }
  /** Around the bot that was hit, wherever that is now. `by` is the bot that hit it. */
  | { type: 'hit'; by: BotId; at: Cell }
  /** Along the edge of the bot's cell that it couldn't cross. */
  | { type: 'move-failed'; at: Cell; facing: Facing }
  /** `bot` took it. `rise` is how far up it is, from 0 to 1. */
  | { type: 'pickup'; bot: BotId; cell: Cell; rise: number };

export type DrawnSensor =
  | { type: 'scan'; cells: Cell[] }
  /** The first `count` of `RADAR_RADII`, on that side of the bot. */
  | { type: 'radar'; from: Cell; side: Facing; count: number };

export interface Picture {
  bots: [DrawnBot, DrawnBot];
  /** The energy that is still there. */
  pickups: Cell[];
  effects: DrawnEffect[];
  sensors: DrawnSensor[];
}

/** From the middle of a bot to where its shots start, and where the other's end. */
const EDGE = 0.34;
/** From the middle of a cell to the bar at its edge. */
const BAR = 0.43;
/** How far to the shooter's right a shot is if there are two. */
const ASIDE = 0.09;
/** How far a bot leans towards a cell that it can't enter. */
const LEAN = 0.1;

/** How far the radar's arcs are from the middle of the bot. */
export const RADAR_RADII = [0.62, 0.95, 1.28];
/** How far an arc goes to each side, in radians. */
export const RADAR_REACH = Math.PI / 5;

/** From its logged place before the turn to the one after it. */
function botAt(view: TurnView, id: BotId, phase: Phase): DrawnBot {
  const { move } = phase;
  const [from, to] = [botIn(view.before, id), botIn(view.after, id)];
  // The short way round.
  const turned = ((angleOf(to.facing) - angleOf(from.facing) + 540) % 360) - 180;
  const failed = view.effects.some(({ type, bot }) => type === 'move-failed' && bot === id);
  const lean = failed && move < 1 ? LEAN * Math.sin(Math.PI * move) : 0;
  const step = STEP[from.facing];
  return {
    id,
    x: to.x - (to.x - from.x) * (1 - move) + step.x * lean,
    y: to.y - (to.y - from.y) * (1 - move) + step.y * lean,
    angle: angleOf(to.facing) - turned * (1 - move),
    health: healthAt(view, id, phase),
  };
}

function drawEffect(effect: Effect, view: TurnView, phase: Phase): DrawnEffect[] {
  switch (effect.type) {
    case 'shot': {
      const { bot: by, from, to, facing, isHit } = effect;
      const step = STEP[facing];
      const far = Math.abs(to.x - from.x) + Math.abs(to.y - from.y);
      // Up to the bot that it hit, or to the far side of the last cell.
      const length = (far + (isHit ? -EDGE : 0.5) - EDGE) * phase.act;
      // Two beams on one line would hide each other.
      const aside = view.effects.filter(({ type }) => type === 'shot').length > 1 ? ASIDE : 0;
      const start = {
        x: from.x + step.x * EDGE - step.y * aside,
        y: from.y + step.y * EDGE + step.x * aside,
      };
      return [{ type: 'shot', by, from: start, facing, length }];
    }
    case 'hit': {
      const { x, y } = botAt(view, effect.bot, phase);
      return phase.act === 1 ? [{ type: 'hit', by: effect.by, at: { x, y } }] : [];
    }
    case 'move-failed': {
      const { x, y } = botIn(view.after, effect.bot);
      const step = STEP[effect.facing];
      const at = { x: x + step.x * BAR, y: y + step.y * BAR };
      return [{ type: 'move-failed', at, facing: effect.facing }];
    }
    case 'pickup':
      return phase.rise > 0
        ? [{ type: 'pickup', bot: effect.bot, cell: effect.cell, rise: phase.rise }]
        : [];
  }
}

/** The cells of a scan and the arcs of a radar appear one after another. */
function drawSensor(effect: SensorEffect, { act }: Phase): DrawnSensor {
  const come = (parts: number) => Math.floor(act * parts);
  if (effect.type === 'radar') {
    const { from, side } = effect;
    return { type: 'radar', from, side, count: come(RADAR_RADII.length) };
  }
  return { type: 'scan', cells: effect.cells.slice(0, come(effect.cells.length)) };
}

export const pictureOf = (view: TurnView, phase: Phase): Picture => ({
  bots: [botAt(view, 'A', phase), botAt(view, 'B', phase)],
  pickups: (phase.hasArrived ? view.after : view.before).pickups,
  effects: view.effects.flatMap((effect) => drawEffect(effect, view, phase)),
  sensors: view.sensors.map((effect) => drawSensor(effect, phase)),
});
