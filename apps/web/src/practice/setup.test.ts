import { matchFixtures } from '@bot-arena/contracts/fixtures';
import { describe, expect, it } from 'vitest';
import type { Cast } from '../replay/cast.ts';
import { MAX_TYPED, readPracticeState, setupOf } from './setup.ts';

const setup = { seed: '8f3a2c', opponent: 'hunter' } as const;

describe('the setup in a history entry', () => {
  it('is read, and nothing else with it', () => {
    expect(readPracticeState({ practice: { ...setup, more: 1 }, script: 'x' })).toEqual(setup);
    const unplayed = { ...setup, unplayed: true };
    expect(readPracticeState({ practice: unplayed })).toEqual(unplayed);
    for (const typed of ['', ' ', '8F3A2C', 'é🤖\r\n<b>', 'x'.repeat(MAX_TYPED)]) {
      expect(readPracticeState({ practice: { ...setup, typed } })).toEqual({ ...setup, typed });
    }
  });

  it.each([
    undefined,
    null,
    'x',
    [],
    {},
    setup,
    { practice: null },
    { practice: '8f3a2c' },
    { practice: { seed: setup.seed } },
    { practice: { opponent: setup.opponent } },
    { practice: { ...setup, seed: '8F3A2C' } },
    { practice: { ...setup, seed: '8f3a2' } },
    { practice: { ...setup, seed: 834923 } },
    { practice: { ...setup, opponent: 'Hunter' } },
    { practice: { ...setup, opponent: 'nobody' } },
    { practice: { ...setup, opponent: '__proto__' } },
    { practice: { ...setup, unplayed: 'yes' } },
    { practice: { ...setup, typed: 1 } },
    { practice: { ...setup, typed: null } },
    { practice: { ...setup, typed: ['8f3a2c'] } },
    { practice: { ...setup, typed: 'x'.repeat(MAX_TYPED + 1) } },
  ])('is nothing in %j', (state) => {
    expect(readPracticeState(state)).toBeNull();
  });
});

it.each<[string, Partial<Cast>, boolean]>([
  ['a practice match', { you: 'A', builtIn: { B: 'hunter' } }, true],
  ['someone else’s bot', { you: 'A' }, false],
  ['no bot of the viewer’s', { builtIn: { B: 'hunter' } }, false],
  // The workshop always has the player as bot A, so there it would be another match.
  ['the player as bot B', { you: 'B', builtIn: { A: 'hunter' } }, false],
])('a match with %s can be played again: %#', (_, cast, isPossible) => {
  const { log } = matchFixtures['full-match'];
  const names = { A: 'Mine', B: 'Hunter' };
  expect(setupOf(log, { names, ...cast })).toEqual(
    isPossible ? { seed: log.seed, opponent: 'hunter' } : null,
  );
});
