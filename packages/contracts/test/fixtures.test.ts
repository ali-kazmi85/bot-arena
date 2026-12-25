import { describe, expect, it } from 'vitest';
import { matchFixtures } from '../fixtures/index.ts';
import type { MatchFixture } from '../fixtures/index.ts';
import {
  endReasonSchema,
  eventLogSchema,
  idleReasonSchema,
  isWonByEnergy,
  matchEventSchema,
  MAX_EVENTS,
  moveFailureSchema,
  radarResultSchema,
  scanResultSchema,
} from '../src/index.ts';
import type { EventLog, MatchEvent } from '../src/index.ts';
import { fixtureFiles, prdExample } from './helpers.ts';
import { checkMatch } from './referee.ts';

const matches = Object.entries(matchFixtures);
const events = matches.flatMap(([, { log }]) => log.turns.flatMap((turn) => turn.events));
const reasons = (type: MatchEvent['type']) =>
  new Set(
    events.flatMap((event) => (event.type === type && 'reason' in event ? event.reason : [])),
  );

describe('every fixture', () => {
  it('is exported', () => {
    const files = matches.flatMap(([name]) => [`${name}.log.json`, `${name}.private.json`]);
    expect(files.sort()).toEqual(fixtureFiles.sort());
  });

  it.each(matches)('%s follows the rules on every turn', (_, match) => {
    checkMatch(match);
  });
});

describe('the fixtures cover', () => {
  it('every event type', () => {
    const types = matchEventSchema.options.map((option) => option.shape.type.value);
    expect(new Set(events.map(({ type }) => type))).toEqual(new Set(types));
  });

  it('every reason a move fails', () => {
    expect(reasons('move-failed')).toEqual(new Set(moveFailureSchema.options));
  });

  it('every reason a bot idles', () => {
    expect(reasons('idle')).toEqual(new Set(idleReasonSchema.options));
  });

  it('every way a match ends', () => {
    expect(reasons('match-end')).toEqual(new Set(endReasonSchema.options));
    const results = matches.map(([, { log }]) => `${log.result.reason} ${log.result.winner}`);
    expect(new Set(results)).toEqual(
      new Set([
        ...['destroyed A', 'destroyed B', 'destroyed null', 'turn-limit B', 'turn-limit null'],
        ...['destroyed-energy A', 'turn-limit-energy B'],
      ]),
    );
  });

  it('both versions of the log, each with a match where health was equal', () => {
    const draws = matches.flatMap(([, { log }]) =>
      log.result.winner === null || isWonByEnergy(log.result.reason) ? log.logVersion : [],
    );
    expect(new Set(draws)).toEqual(new Set([1, 2]));
  });

  it('every sensor result', () => {
    const steps = matches.flatMap(([, { traces }]) =>
      [traces.A, traces.B].flatMap(({ turns }) => turns.flatMap((turn) => turn.steps)),
    );
    const results = new Set(steps.flatMap((step) => ('result' in step ? step.result : [])));
    expect(results).toEqual(new Set([...scanResultSchema.options, ...radarResultSchema.options]));
  });
});

it('has a turn with as many events as a turn can have', () => {
  const counts = matches.flatMap(([, { log }]) => log.turns.map((turn) => turn.events.length));
  expect(Math.max(...counts)).toBe(MAX_EVENTS);
});

describe("the PRD's event log example", () => {
  const example = JSON.parse(prdExample('Event log')) as EventLog;

  it('is rejected as printed, with 1 turn and a result of 47', () => {
    expect(eventLogSchema.safeParse(example).error?.issues.map(({ message }) => message)).toEqual([
      'The result says 47 turns, but the log has 1.',
      'The last turn, and only that one, must have a match-end event.',
    ]);
  });

  it('validates once its other 46 turns are filled in, as the full match', () => {
    const { log } = matchFixtures['full-match'];
    const completed = { ...example, turns: [...example.turns, ...log.turns.slice(1)] };
    expect(eventLogSchema.safeParse(completed).error).toBeUndefined();
    expect(completed).toEqual(log);
  });

  it('has every event type in the full match', () => {
    const types = matchFixtures['full-match'].log.turns.flatMap((turn) => turn.events);
    expect(new Set(types.map(({ type }) => type)).size).toBe(matchEventSchema.options.length);
  });
});

// Without these, a check that accepts anything would look like a set of correct fixtures.
describe('the rules check rejects', () => {
  type Change = (match: MatchFixture) => void;
  const turn = ({ log }: MatchFixture, number: number) => {
    const found = log.turns[number - 1];
    if (!found) throw new Error(`There is no turn ${number}.`);
    return found;
  };

  /** Changes the result in both places that have it. */
  const end = ({ log }: MatchFixture, result: Pick<EventLog['result'], 'winner' | 'reason'>) => {
    Object.assign(log.result, result);
    Object.assign(log.turns.at(-1)?.events.at(-1) ?? {}, result);
  };

  it.each<[string, keyof typeof matchFixtures, Change]>([
    ['a bot in the wrong cell', 'full-match', (m) => (turn(m, 2).state.bots[0].x = 3)],
    ['a bot facing the wrong way', 'full-match', (m) => (turn(m, 1).state.bots[0].facing = 'west')],
    ['health that no hit explains', 'full-match', (m) => (turn(m, 5).state.bots[1].health = 2)],
    ['a hit that costs 2 health', 'full-match', (m) => (turn(m, 17).state.bots[0].health = 1)],
    ['a pickup that stays', 'full-match', (m) => turn(m, 30).state.pickups.push({ x: 1, y: 8 })],
    ['a pickup that disappears', 'full-match', (m) => turn(m, 3).state.pickups.pop()],
    ['events in another order', 'full-match', (m) => turn(m, 2).events.reverse()],
    ['a missing event', 'full-match', (m) => turn(m, 2).events.pop()],
    ['the wrong winner', 'full-match', (m) => (m.log.result.winner = 'B')],
    ['the wrong end reason', 'full-match', (m) => (m.log.result.reason = 'turn-limit')],
    [
      'a tie that energy broke, as a draw',
      'energy-turn-limit',
      (m) => {
        end(m, { winner: null, reason: 'turn-limit' });
      },
    ],
    [
      'the bot that took less energy as the winner',
      'energy-mutual-destruction',
      (m) => {
        end(m, { winner: 'B', reason: 'destroyed-energy' });
      },
    ],
    [
      'a winner although both took equally much',
      'energy-equal',
      (m) => {
        end(m, { winner: 'A', reason: 'destroyed-energy' });
      },
    ],
    ['energy that breaks a tie in version 1', 'energy-turn-limit', (m) => (m.log.logVersion = 1)],
    ['a match that stops early', 'full-match', (m) => m.log.turns.pop()],
    ['a turn after the end', 'full-match', (m) => m.log.turns.push(turn(m, 47))],
    ['another script', 'full-match', (m) => (m.scripts.A = m.scripts.B)],
    ['a wrong sensor result', 'full-match', (m) => m.traces.B.turns[0]?.steps.pop()],
    [
      'a scan that stops in the wrong cell',
      'full-match',
      (m) => {
        const step = m.traces.B.turns[0]?.steps.find((s) => 'x' in s);
        if (step && 'x' in step) step.x = 5;
      },
    ],
    [
      'a trace turn after the end',
      'full-match',
      (m) => m.traces.B.turns.push({ turn: 48, steps: [] }),
    ],
    ['a start that is not rotated', 'full-match', (m) => (m.log.initialState.bots[1].x = 8)],
    [
      'a start on a pickup',
      'turn-limit-draw',
      (m) => {
        m.log.initialState.pickups.splice(0, 2, { x: 0, y: 0 }, { x: 11, y: 11 });
      },
    ],
    [
      'a start on a wall',
      'turn-limit-draw',
      (m) => {
        m.log.initialState.pickups.splice(0, 2, { x: 6, y: 1 }, { x: 5, y: 10 });
      },
    ],
    [
      'a failed move with another reason',
      'move-failures',
      (m) => {
        for (const event of turn(m, 5).events) {
          if (event.type === 'move-failed') event.reason = 'occupied';
        }
      },
    ],
    [
      'a shot that goes too far',
      'move-failures',
      (m) => {
        for (const event of turn(m, 3).events) if (event.type === 'shot') event.x = 0;
      },
    ],
  ])('%s', (_, name, change) => {
    const match = structuredClone(matchFixtures[name]);
    change(match);
    expect(() => {
      checkMatch(match);
    }).toThrow();
  });
});
