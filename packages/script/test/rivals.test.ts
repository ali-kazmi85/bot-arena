import { MATCHES_PER_SERIES } from '@bot-arena/contracts';
import { describe, expect, it } from 'vitest';
import {
  builtInBots,
  CHALLENGE_STARTS,
  findBuiltInBot,
  findRival,
  formatProgram,
  parseScript,
  rivalPrograms,
  rivals,
} from '../src/index.ts';

it('has three rivals that nobody can take for a built-in bot', () => {
  expect(rivals).toHaveLength(3);
  const bots = [...builtInBots, ...rivals];
  expect(new Set(bots.map(({ id }) => id)).size).toBe(bots.length);
  expect(new Set(bots.map(({ name }) => name)).size).toBe(bots.length);
  for (const { id } of rivals) expect(findBuiltInBot(id)).toBeUndefined();
});

it('finds a rival only by its ID', () => {
  expect(findRival('patrol')?.name).toBe('Patrol');
  for (const id of ['Patrol', 'hunter', '', 'constructor', null, 7, {}]) {
    expect(findRival(id)).toBeUndefined();
  }
});

it('has as many starts in a challenge as a ranked series has matches', () => {
  expect(CHALLENGE_STARTS).toBe(MATCHES_PER_SERIES);
});

describe.each(rivals)('$name', ({ id, text, target, description, hint }) => {
  it('has a script without problems, the same as text and as an AST', () => {
    expect(parseScript(text)).toMatchObject({ errors: [], warnings: [] });
    expect(parseScript(text).program).toEqual(rivalPrograms[id]);
    expect(formatProgram(rivalPrograms[id]).text).toBe(text);
  });

  it('has a target that takes more than half of the matches, and one line about each thing', () => {
    expect(target).toBeGreaterThan(CHALLENGE_STARTS / 2);
    expect(target).toBeLessThan(CHALLENGE_STARTS);
    for (const line of [description, hint]) {
      expect(line.length).toBeGreaterThan(20);
      expect(line.length).toBeLessThanOrEqual(90);
      expect(line).not.toMatch(/\n/);
    }
  });
});
