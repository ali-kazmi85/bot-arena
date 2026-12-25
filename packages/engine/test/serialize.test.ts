import { arena1, eventLogSchema } from '@bot-arena/contracts';
import type { EventLog } from '@bot-arena/contracts';
import { matchFixtures } from '@bot-arena/contracts/fixtures';
import { describe, expect, it } from 'vitest';
import { playMatch, serializeLog } from '../src/index.ts';
import { canonicalJson } from '../src/serialize.ts';
import { hunter, loop, move, program, shoot, turn, when } from './helpers.ts';
import { checkMatch } from './replay.ts';

/** The same data with every object's keys added in the opposite order. */
function reversed(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return value;
  if (Array.isArray(value)) return value.map(reversed);
  return Object.fromEntries(
    Object.entries(value)
      .reverse()
      .map(([key, member]) => [key, reversed(member)]),
  );
}

const logs = Object.entries(matchFixtures).map(([name, { log }]) => [name, log] as const);

describe('a serialized log', () => {
  it('is compact JSON with its keys in alphabetical order', () => {
    const log: EventLog = {
      logVersion: 1,
      engineVersion: '1.0.0',
      mapId: 'arena-1',
      seed: '00002a',
      initialState: {
        bots: [
          { id: 'A', x: 10, y: 4, facing: 'east', health: 3 },
          { id: 'B', x: 1, y: 7, facing: 'west', health: 3 },
        ],
        pickups: [{ x: 5, y: 4 }],
      },
      turns: [],
      result: { winner: null, reason: 'turn-limit', turns: 200 },
    };
    expect(serializeLog(log)).toBe(
      '{"engineVersion":"1.0.0","initialState":{"bots":[' +
        '{"facing":"east","health":3,"id":"A","x":10,"y":4},' +
        '{"facing":"west","health":3,"id":"B","x":1,"y":7}],"pickups":[{"x":5,"y":4}]},' +
        '"logVersion":1,"mapId":"arena-1",' +
        '"result":{"reason":"turn-limit","turns":200,"winner":null},"seed":"00002a","turns":[]}',
    );
  });

  it.each(logs)('has the same bytes whatever order its keys were added in: %s', (_, log) => {
    const other = reversed(log) as EventLog;
    expect(JSON.stringify(other)).not.toBe(JSON.stringify(log));
    expect(serializeLog(other)).toBe(serializeLog(log));
  });

  it.each(logs)('is plain ASCII and reads back as the same log: %s', (_, log) => {
    const text = serializeLog(log);
    expect(text).toMatch(/^[!-~]+$/);
    expect(eventLogSchema.parse(JSON.parse(text))).toEqual(log);
  });
});

describe('pinned matches', () => {
  const charger = program([
    loop(null, [
      when(
        [
          ['scan enemy', [shoot()]],
          ['scan energy', [move()]],
          ['scan wall', [turn('left')]],
        ],
        [move()],
      ),
    ]),
  ]);
  const sentry = program([loop(null, [when([['scan enemy', [shoot()]]], [turn('right')])])]);

  // If one of these fails, the same inputs no longer give the same log. From the first production
  // ranked match, that needs a new engine version (ADR-004), not an updated file.
  it.each([
    ['won by A', '2aa62a', charger, '1.0.0'],
    ['won by B', '46cc27', sentry, '1.0.0'],
    ['drawn', '3bb56e', sentry, '1.0.0'],
    ['destroyed energy', '0c25c5', charger, '1.1.0'],
    ['turn limit energy', '007bbc', sentry, '1.1.0'],
  ] as const)('%s', async (name, seed, opponent, version) => {
    const scripts = { A: hunter, B: opponent };
    const { log, traces } = playMatch({ map: arena1, seed, scripts }, version);
    expect(checkMatch({ log, traces }, scripts).problems).toEqual([]);
    const lines = [serializeLog(log), canonicalJson(traces.A), canonicalJson(traces.B)];
    await expect(lines.join('\n') + '\n').toMatchFileSnapshot(
      `pinned/${name.replaceAll(' ', '-')}.txt`,
    );
  });
});
