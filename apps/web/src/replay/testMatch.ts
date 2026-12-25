import {
  eventLogSchema,
  isWonByEnergy,
  type BotId,
  type EventLog,
  type MatchEvent,
  type MatchState,
  type Trace,
  type TraceStep,
} from '@bot-arena/contracts';

/** A bot, as in `at(5, 6, 'west')`. */
export const at = (
  x: number,
  y: number,
  facing: MatchState['bots'][0]['facing'] = 'north',
  health = 3,
) => ({ x, y, facing, health });

type Place = ReturnType<typeof at>;
export interface TestTurn {
  events: MatchEvent[];
  A?: Place;
  B?: Place;
  pickups?: MatchState['pickups'];
}

/** A log that the contract allows, whatever the game's rules would say. Bots stay unless moved. */
export function testLog(
  { A, B, pickups }: { A: Place; B: Place; pickups?: MatchState['pickups'] },
  turns: TestTurn[],
  { winner, reason }: Pick<EventLog['result'], 'winner' | 'reason'> = {
    winner: null,
    reason: 'turn-limit',
  },
  logVersion: EventLog['logVersion'] = isWonByEnergy(reason) ? 2 : 1,
): EventLog {
  const state = (a: Place, b: Place, left: MatchState['pickups']): MatchState => ({
    bots: [
      { id: 'A', ...a },
      { id: 'B', ...b },
    ],
    pickups: left,
  });
  const corners = [at(0, 0), at(11, 0), at(0, 11), at(11, 11)].map(({ x, y }) => ({ x, y }));
  let [a, b, left] = [A, B, pickups ?? corners];
  const initialState = state(a, b, left);
  const logged = turns.map(({ events, ...changed }, index) => {
    [a, b, left] = [changed.A ?? a, changed.B ?? b, changed.pickups ?? left];
    const end: MatchEvent[] =
      index === turns.length - 1 ? [{ type: 'match-end', winner, reason }] : [];
    return { turn: index + 1, events: [...events, ...end], state: state(a, b, left) };
  });
  return eventLogSchema.parse({
    logVersion,
    engineVersion: logVersion === 1 ? '1.0.0' : '1.1.0',
    mapId: 'arena-1',
    seed: '8f3a2c',
    initialState,
    turns: logged,
    result: { winner, reason, turns: turns.length },
  });
}

/** A trace with these steps on each turn. */
export const testTrace = (bot: BotId, turns: TraceStep[][]): Trace => ({
  traceVersion: 1,
  bot,
  turns: turns.map((steps, index) => ({ turn: index + 1, steps })),
});
