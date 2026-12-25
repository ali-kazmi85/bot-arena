import {
  botIdSchema,
  eventLogSchema,
  mapIdSchema,
  traceSchema,
  type BotId,
  type EventLog,
  type Trace,
} from '@bot-arena/contracts';
import { mayReveal, type Cast } from './cast.ts';
import { cellsAhead } from './grid.ts';
import { gameScript, ownScript, type ShownScript } from './matchScript.ts';
import { scriptFits } from './scriptFits.ts';

/** A checked match. */
export interface Replay {
  log: EventLog;
  /** Only of bots that this viewer may see it of, and was given it for. */
  traces: Partial<Record<BotId, Trace>>;
  /** Only of bots that have a trace above, which fits it. */
  scripts: Partial<Record<BotId, ShownScript>>;
}

/** What comes with a log. The traces and the script are checked, so they can come from anywhere. */
export interface Extras {
  cast: Cast;
  traces?: Partial<Record<BotId, unknown>> | undefined;
  /** A `MatchScript`: what the viewer's own bot ran. The game knows the built-in bots' scripts. */
  script?: unknown;
}

export type OpenedReplay =
  /** `problem` says why a trace or script was left out. */
  { replay: Replay; problem: string | null } | { replay: null; problem: string };

const UNSUPPORTED =
  'This replay can’t be shown. It uses a format or a map that this version of the game doesn’t know. Reload the page to get the latest version.';
const DAMAGED = 'This replay can’t be shown, because its data is damaged or incomplete.';
const WRONG_TRACE = 'The sensor readings don’t fit this match, so they aren’t shown.';
const WRONG_SCRIPT = 'The script doesn’t fit this match, so it isn’t shown.';

/** Whether the log says that it's from another release, rather than being broken. */
function isUnsupported(log: unknown): boolean {
  if (typeof log !== 'object' || log === null) return false;
  const { logVersion, mapId } = log as Record<string, unknown>;
  const isKnown = eventLogSchema.shape.logVersion.safeParse(logVersion).success;
  const isOtherVersion = Number.isInteger(logVersion) && !isKnown;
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

/** Checks data from outside. A match with a wrong trace or script can still be watched, without it. */
export function openReplay(log: unknown, { cast, traces = {}, script }: Extras): OpenedReplay {
  const checked = eventLogSchema.safeParse(log);
  if (!checked.success)
    return { replay: null, problem: isUnsupported(log) ? UNSUPPORTED : DAMAGED };
  const replay: Replay = { log: checked.data, traces: {}, scripts: {} };
  let problem: string | null = null;
  // The player only hears about their own bot. Another player's things are left out without a word,
  // even if they were passed in by mistake.
  for (const bot of botIdSchema.options) {
    if (traces[bot] === undefined || !mayReveal(cast, bot)) continue;
    const isOwn = bot === cast.you;
    const { data: trace } = traceSchema.safeParse(traces[bot]);
    if (!trace || !fits(trace, checked.data, bot)) {
      if (isOwn) problem = WRONG_TRACE;
      continue;
    }
    const gameBot = isOwn ? undefined : (cast.builtIn?.[bot] ?? cast.rival?.[bot]?.id);
    const shown = gameBot === undefined ? ownScript(script) : gameScript(gameBot);
    const isRight = shown !== null && scriptFits(shown, trace, checked.data);
    // Then it isn't that bot of the game, so what it did may be private.
    if (!isOwn && !isRight) continue;
    replay.traces[bot] = trace;
    if (isRight) replay.scripts[bot] = shown;
    else if (script !== undefined) problem = WRONG_SCRIPT;
  }
  return { replay, problem };
}
