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
 * How each released version differs from the others. From the first production ranked match, any
 * change to what the engine outputs needs a new version here, and the old ones have to go on giving
 * the same logs, byte for byte (ADR-004). `apps/api/test/recorded` has what each one gave.
 */
export const releases = {
  '1.0.0': { logVersion: 1, energyBreaksTies: false },
  '1.1.0': { logVersion: 2, energyBreaksTies: true },
} as const;
export type EngineVersion = keyof typeof releases;
type Release = (typeof releases)[EngineVersion];

export const ENGINE_VERSIONS = Object.keys(releases) as EngineVersion[];
/** What new matches are played with. Written in every log. */
export const ENGINE_VERSION: EngineVersion = '1.1.0';

export const isEngineVersion = (version: string): version is EngineVersion =>
  Object.hasOwn(releases, version);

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

type Outcome = Omit<EventLog['result'], 'turns'>;

/** Bot A's number first, then bot B's. `null` if they're equal. */
const more = (a: number, b: number): BotId | null => (a === b ? null : a > b ? 'A' : 'B');

/** How the match ended, or `null` if it goes on. `taken` is how many pickups each bot took. */
function outcome(
  { bots: [a, b] }: MatchState,
  turn: number,
  taken: Record<BotId, number>,
  { energyBreaksTies }: Release,
): Outcome | null {
  const destroyed = a.health === 0 || b.health === 0;
  if (!destroyed && turn < MAX_TURNS) return null;
  const winner = more(a.health, b.health);
  const byEnergy = winner === null && energyBreaksTies ? more(taken.A, taken.B) : null;
  if (byEnergy) {
    return { winner: byEnergy, reason: destroyed ? 'destroyed-energy' : 'turn-limit-energy' };
  }
  return { winner, reason: destroyed ? 'destroyed' : 'turn-limit' };
}

/** Plays a match from a given state. `playMatch` is the one to use outside this package. */
export function playFrom(
  map: ArenaMap,
  initialState: MatchState,
  scripts: MatchInput['scripts'],
  release: Release = releases[ENGINE_VERSION],
): Pick<EventLog, 'turns' | 'result'> & Pick<MatchOutput, 'traces'> {
  const turns: MatchTurn[] = [];
  const traces: MatchOutput['traces'] = {
    A: { traceVersion: 1, bot: 'A', turns: [] },
    B: { traceVersion: 1, bot: 'B', turns: [] },
  };
  let positions = both((own) => startOf(scripts[initialState.bots[own].id]));
  let state = initialState;
  const taken = { A: 0, B: 0 };

  for (let turn = 1; ; turn += 1) {
    const { bots, pickups } = state;
    const ran = both((own, other) =>
      runScript(positions[own], { map, bot: bots[own], enemy: bots[other], pickups }),
    );
    positions = both((own) => ran[own].position);
    both((own) => traces[bots[own].id].turns.push({ turn, steps: ran[own].steps }));

    const { events, state: after } = resolveTurn(map, state, [ran[0].choice, ran[1].choice]);
    for (const event of events) if (event.type === 'pickup') taken[event.bot] += 1;
    const end = outcome(after, turn, taken, release);
    if (end) events.push({ type: 'match-end', ...end });
    turns.push({ turn, events, state: after });
    if (end) return { turns, traces, result: { ...end, turns: turn } };
    state = after;
  }
}

/**
 * Plays a whole match, as the current version does or as an older one did. The same input and
 * version always give the same output. Throws if the map, the seed or a script doesn't follow the
 * contracts.
 */
export function playMatch(
  input: MatchInput,
  engineVersion: EngineVersion = ENGINE_VERSION,
): MatchOutput {
  const release = releases[engineVersion];
  const map = mapSchema.parse(input.map);
  const { seed } = input;
  const scripts = {
    A: programSchema.parse(input.scripts.A),
    B: programSchema.parse(input.scripts.B),
  };
  const initialState = setUpMatch(map, seed);
  const { turns, result, traces } = playFrom(map, initialState, scripts, release);
  return {
    log: {
      logVersion: release.logVersion,
      engineVersion,
      mapId: map.id,
      seed,
      initialState,
      turns,
      result,
    },
    traces,
  };
}
