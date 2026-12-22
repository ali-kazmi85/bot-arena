import { mapSchema, MAX_TURNS, programSchema } from '@bot-arena/contracts';
import type {
  ArenaMap,
  BotId,
  EventLog,
  MatchState,
  MatchTurn,
  Program,
  Trace,
} from '@bot-arena/contracts';
import { runScript, startOf } from './interpreter.ts';
import { both, resolveTurn } from './resolve.ts';
import { setUpMatch } from './setup.ts';

/**
 * Written in every log. From the first production ranked match, any change to what the engine
 * outputs needs a new version, and the old one stays available (ADR-004).
 */
export const ENGINE_VERSION = '1.0.0';

export interface MatchInput {
  map: ArenaMap;
  /** Six lowercase hexadecimal digits. */
  seed: string;
  scripts: Record<BotId, Program>;
}

export interface MatchOutput {
  /** Public. */
  log: EventLog;
  /** Each one is private to that bot's owner. */
  traces: Record<BotId, Trace>;
}

/** How the match ended, or `null` if it goes on. */
function outcome({ bots: [a, b] }: MatchState, turn: number) {
  const destroyed = a.health === 0 || b.health === 0;
  if (!destroyed && turn < MAX_TURNS) return null;
  const winner: BotId | null = a.health === b.health ? null : a.health > b.health ? 'A' : 'B';
  return { winner, reason: destroyed ? ('destroyed' as const) : ('turn-limit' as const) };
}

/** Plays a match from a given state. `playMatch` is the one to use outside this package. */
export function playFrom(
  map: ArenaMap,
  initialState: MatchState,
  scripts: MatchInput['scripts'],
): Pick<EventLog, 'turns' | 'result'> & Pick<MatchOutput, 'traces'> {
  const turns: MatchTurn[] = [];
  const traces: MatchOutput['traces'] = {
    A: { traceVersion: 1, bot: 'A', turns: [] },
    B: { traceVersion: 1, bot: 'B', turns: [] },
  };
  let positions = both((own) => startOf(scripts[initialState.bots[own].id]));
  let state = initialState;

  for (let turn = 1; ; turn += 1) {
    const { bots, pickups } = state;
    const ran = both((own, other) =>
      runScript(positions[own], { map, bot: bots[own], enemy: bots[other], pickups }),
    );
    positions = both((own) => ran[own].position);
    both((own) => traces[bots[own].id].turns.push({ turn, steps: ran[own].steps }));

    const { events, state: after } = resolveTurn(map, state, [ran[0].choice, ran[1].choice]);
    const end = outcome(after, turn);
    if (end) events.push({ type: 'match-end', ...end });
    turns.push({ turn, events, state: after });
    if (end) return { turns, traces, result: { ...end, turns: turn } };
    state = after;
  }
}

/**
 * Plays a whole match. The same input always gives the same output. Throws if the map, the seed
 * or a script doesn't follow the contracts.
 */
export function playMatch(input: MatchInput): MatchOutput {
  const map = mapSchema.parse(input.map);
  const { seed } = input;
  const scripts = {
    A: programSchema.parse(input.scripts.A),
    B: programSchema.parse(input.scripts.B),
  };
  const initialState = setUpMatch(map, seed);
  const { turns, result, traces } = playFrom(map, initialState, scripts);
  return {
    log: {
      logVersion: 1,
      engineVersion: ENGINE_VERSION,
      mapId: map.id,
      seed,
      initialState,
      turns,
      result,
    },
    traces,
  };
}
