import { arena1 } from '@bot-arena/contracts';
import type { MatchEvent } from '@bot-arena/contracts';
import { matchFixtures } from '@bot-arena/contracts/fixtures';
import { describe, expect, it } from 'vitest';
import { runScript, startOf } from '../src/interpreter.ts';
import type { Choice } from '../src/interpreter.ts';

/** The event types that can be a bot's own doing, by the choice behind them. */
const causes: Partial<Record<MatchEvent['type'], Choice['type']>> = {
  shot: 'shoot',
  turn: 'turn',
  move: 'move',
  'move-failed': 'move',
  idle: 'idle',
};
const clockwise = ['north', 'east', 'south', 'west'];

describe.each(Object.entries(matchFixtures))('%s', (_, { log, scripts, traces }) => {
  it.each([
    ['A', 0, 1],
    ['B', 1, 0],
  ] as const)('bot %s runs its trace and chooses what the log shows', (id, own, other) => {
    let position = startOf(scripts[id]);
    let state: Pick<typeof log.initialState, 'bots' | 'pickups'> = log.initialState;
    const checked = log.turns.map(({ turn, events, state: after }) => {
      const { bots, pickups } = state;
      const result = runScript(position, {
        map: arena1,
        bot: bots[own],
        enemy: bots[other],
        pickups,
      });
      position = result.position;

      const event = events.find((e) => 'bot' in e && e.bot === id && causes[e.type]);
      if (event) {
        expect(result.choice.type).toBe(causes[event.type]);
        if (event.type === 'idle')
          expect(result.choice).toEqual({ type: 'idle', reason: event.reason });
        if (event.type === 'turn') {
          const from = clockwise.indexOf(bots[own].facing);
          const quarters = (clockwise.indexOf(event.facing) - from + 4) % 4;
          expect(result.choice).toEqual({
            type: 'turn',
            direction: quarters === 1 ? 'right' : 'left',
          });
        }
      } else {
        // Only a bot that was destroyed before it could act logs nothing of its own.
        expect(after.bots[own].health).toBe(0);
      }
      state = after;
      return { turn, steps: result.steps };
    });
    expect(checked).toEqual(traces[id].turns);
  });
});
