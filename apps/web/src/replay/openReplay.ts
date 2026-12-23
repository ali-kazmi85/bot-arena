import {
  botIdSchema,
  eventLogSchema,
  mapIdSchema,
  traceSchema,
  type BotId,
  type EventLog,
  type Trace,
} from '@bot-arena/contracts';
import { cellsAhead } from './grid.ts';

/** A checked match. `traces` has only the bots whose trace this viewer was given. */
export interface Replay {
  log: EventLog;
  traces: Partial<Record<BotId, Trace>>;
}

export type OpenedReplay =
  /** `problem` says why a trace was left out. */
  { replay: Replay; problem: string | null } | { replay: null; problem: string };

const UNSUPPORTED =
  'This replay can’t be shown. It uses a format or a map that this version of the game doesn’t know. Reload the page to get the latest version.';
const DAMAGED = 'This replay can’t be shown, because its data is damaged or incomplete.';
const WRONG_TRACE = 'The sensor readings don’t fit this match, so they aren’t shown.';

/** Whether the log says that it's from another release, rather than being broken. */
function isUnsupported(log: unknown): boolean {
  if (typeof log !== 'object' || log === null) return false;
  const { logVersion, mapId } = log as Record<string, unknown>;
  const isOtherVersion = Number.isInteger(logVersion) && logVersion !== 1;
  return isOtherVersion || (typeof mapId === 'string' && !mapIdSchema.safeParse(mapId).success);
}

/**
 * Whether the trace can be drawn on this match: it has the same turns, and each scan ran straight
 * ahead of where the log has the bot.
 */
function fits(trace: Trace, log: EventLog, bot: BotId): boolean {
  if (trace.bot !== bot || trace.turns.length !== log.turns.length) return false;
  return trace.turns.every(({ steps }, index) => {
    const start = stateAt(log, index).bots[bot === 'A' ? 0 : 1];
    return steps.every(
      (step) =>
        !('sensor' in step && step.sensor === 'scan') ||
        cellsAhead(start, start.facing, step) !== null,
    );
  });
}

/** The logged state after a turn. Turn 0 is the start of the match. */
export function stateAt(log: EventLog, turn: number) {
  const state = turn === 0 ? log.initialState : log.turns[turn - 1]?.state;
  if (!state) throw new RangeError(`The match has no turn ${turn}.`);
  return state;
}

/** Checks data from outside. A match with a wrong trace can still be watched, without it. */
export function openReplay(
  log: unknown,
  traces: Partial<Record<BotId, unknown>> = {},
): OpenedReplay {
  const checked = eventLogSchema.safeParse(log);
  if (!checked.success)
    return { replay: null, problem: isUnsupported(log) ? UNSUPPORTED : DAMAGED };
  const replay: Replay = { log: checked.data, traces: {} };
  let problem: string | null = null;
  for (const bot of botIdSchema.options) {
    if (traces[bot] === undefined) continue;
    const trace = traceSchema.safeParse(traces[bot]);
    if (trace.success && fits(trace.data, checked.data, bot)) replay.traces[bot] = trace.data;
    else problem = WRONG_TRACE;
  }
  return { replay, problem };
}
