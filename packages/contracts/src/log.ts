import { z } from 'zod';
import { botIdSchema, cellSchema, facingSchema } from './grid.ts';
import { mapIdSchema } from './map.ts';

// The event log is public, so nothing here may hold script text, AST node IDs or sensor results.
// Every object is strict and every string is an enum or a short pattern.

export const MAX_HEALTH = 3;
export const MAX_TURNS = 200;
export const PICKUPS_PER_MATCH = 4;
/** Each bot's action logs at most 2 events (`shot` and `hit`, or `move` and `pickup`), then `match-end`. */
export const MAX_EVENTS = 5;

export const engineVersionSchema = z.string().regex(/^(0|[1-9]\d{0,3})(\.(0|[1-9]\d{0,3})){2}$/);
export const seedSchema = z.string().regex(/^[0-9a-f]{6}$/);
export const turnNumberSchema = z.int().min(1).max(MAX_TURNS);

const health = z.int().min(0).max(MAX_HEALTH);

/**
 * - `wall`: the next cell is a wall or outside the grid.
 * - `same-cell`: both bots tried to enter the same cell.
 * - `swap`: the bots tried to change places.
 * - `occupied`: the other bot is in the next cell and didn't leave it.
 */
export const moveFailureSchema = z.enum(['wall', 'same-cell', 'swap', 'occupied']);
export type MoveFailure = z.infer<typeof moveFailureSchema>;

/**
 * - `instruction-limit`: the script used all its instructions without choosing an action.
 * - `script-ended`: the script had nothing left to run.
 */
export const idleReasonSchema = z.enum(['instruction-limit', 'script-ended']);
export type IdleReason = z.infer<typeof idleReasonSchema>;

/**
 * - `destroyed`: one bot was destroyed, or both on the same turn, with no winner.
 * - `turn-limit`: the last turn ended. The bot with more health won, or nobody.
 * - `destroyed-energy`: both bots were destroyed on the same turn, and the winner took more energy.
 * - `turn-limit-energy`: the last turn ended with equal health, and the winner took more energy.
 *
 * Only logs from version 2 have the last two. In those, a match without a winner had equal energy.
 */
export const endReasonSchema = z.enum([
  'destroyed',
  'turn-limit',
  'destroyed-energy',
  'turn-limit-energy',
]);
export type EndReason = z.infer<typeof endReasonSchema>;

/** Whether the winner won because it took more energy, and not by health. */
export const isWonByEnergy = (reason: EndReason): boolean =>
  reason === 'destroyed-energy' || reason === 'turn-limit-energy';

const outcome = { winner: botIdSchema.nullable(), reason: endReasonSchema };

/** `bot` is the bot the event happens to. The options are in the order a turn logs them. */
export const matchEventSchema = z.discriminatedUnion('type', [
  /** The bot fired. The cell is the last one the shot reached, or the bot's own if none. */
  z.strictObject({ type: z.literal('shot'), bot: botIdSchema, ...cellSchema.shape }),
  /** The bot was hit by the other bot's shot. `health` is what it has left. */
  z.strictObject({ type: z.literal('hit'), bot: botIdSchema, health }),
  /** The bot turned. `facing` is its new direction. */
  z.strictObject({ type: z.literal('turn'), bot: botIdSchema, facing: facingSchema }),
  /** The bot moved. The cell is its new position. */
  z.strictObject({ type: z.literal('move'), bot: botIdSchema, ...cellSchema.shape }),
  /** The bot tried to move and stayed where it was. */
  z.strictObject({
    type: z.literal('move-failed'),
    bot: botIdSchema,
    reason: moveFailureSchema,
  }),
  /** The bot took the pickup in the cell. `health` is what it has now. */
  z.strictObject({ type: z.literal('pickup'), bot: botIdSchema, ...cellSchema.shape, health }),
  z.strictObject({ type: z.literal('idle'), bot: botIdSchema, reason: idleReasonSchema }),
  z.strictObject({ type: z.literal('match-end'), ...outcome }),
]);
export type MatchEvent = z.infer<typeof matchEventSchema>;

const botState = <Id extends 'A' | 'B'>(id: Id) =>
  z.strictObject({ id: z.literal(id), ...cellSchema.shape, facing: facingSchema, health });

const bots = z.tuple([botState('A'), botState('B')]);

/** The state after a turn. `pickups` are those left, in their starting order. */
export const matchStateSchema = z.strictObject({
  bots,
  pickups: z.array(cellSchema).max(PICKUPS_PER_MATCH),
});
export type MatchState = z.infer<typeof matchStateSchema>;

/** `pickups` lists each pickup followed by its rotated partner. */
export const initialStateSchema = z.strictObject({
  bots,
  pickups: z.array(cellSchema).length(PICKUPS_PER_MATCH),
});

const eventOrder = matchEventSchema.options.map((option) => option.shape.type.value);

/** Where an event belongs in its turn: by step, then bot A before bot B. */
function rank(event: MatchEvent): number {
  // A successful and a failed move are the same step.
  const step = event.type === 'move-failed' ? 'move' : event.type;
  return eventOrder.indexOf(step) * 2 + ('bot' in event && event.bot === 'B' ? 1 : 0);
}

export const matchTurnSchema = z.strictObject({
  turn: turnNumberSchema,
  events: z
    .array(matchEventSchema)
    .min(1)
    .max(MAX_EVENTS)
    .superRefine((events, context) => {
      for (const [index, event] of events.entries()) {
        const previous = events[index - 1];
        if (previous && rank(event) <= rank(previous)) {
          const message = 'Events must follow the order a turn resolves in, without repeats.';
          context.addIssue({ code: 'custom', path: [index], message });
        }
      }
    }),
  state: matchStateSchema,
});
export type MatchTurn = z.infer<typeof matchTurnSchema>;

/**
 * A whole match. This checks the format and that its parts agree with each other. It doesn't
 * check the game rules, which belong to the engine.
 */
export const eventLogSchema = z
  .strictObject({
    /** Version 1 is from before energy broke ties. Both have the same fields. */
    logVersion: z.literal([1, 2]),
    engineVersion: engineVersionSchema,
    mapId: mapIdSchema,
    seed: seedSchema,
    initialState: initialStateSchema,
    turns: z.array(matchTurnSchema).min(1).max(MAX_TURNS),
    result: z.strictObject({ ...outcome, turns: turnNumberSchema }),
  })
  .superRefine(({ logVersion, turns, result }, context) => {
    if (isWonByEnergy(result.reason) && (logVersion === 1 || result.winner === null)) {
      const message = 'Only a match with a winner, from log version 2 on, can be won by energy.';
      context.addIssue({ code: 'custom', path: ['result', 'reason'], message });
    }
    if (result.turns !== turns.length) {
      const message = `The result says ${result.turns} turns, but the log has ${turns.length}.`;
      context.addIssue({ code: 'custom', path: ['result', 'turns'], message });
    }
    for (const [index, { turn, events }] of turns.entries()) {
      if (turn !== index + 1) {
        const message = `Turns must be numbered from 1: expected ${index + 1}, not ${turn}.`;
        context.addIssue({ code: 'custom', path: ['turns', index, 'turn'], message });
      }
      const path = ['turns', index, 'events'];
      const end = events.find((event) => event.type === 'match-end');
      const isLast = index === turns.length - 1;
      if ((end !== undefined) !== isLast) {
        const message = 'The last turn, and only that one, must have a match-end event.';
        context.addIssue({ code: 'custom', path, message });
      } else if (end && (end.winner !== result.winner || end.reason !== result.reason)) {
        const message = 'The match-end event and the result must agree.';
        context.addIssue({ code: 'custom', path, message });
      }
    }
  });
export type EventLog = z.infer<typeof eventLogSchema>;
