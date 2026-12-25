import { arena1 } from '@bot-arena/contracts';
import { ENGINE_VERSION, playMatch } from '@bot-arena/engine';
import { builtInBots, builtInPrograms } from '@bot-arena/script';
import { describe, expect, it } from 'vitest';
import { mayReveal } from '../replay/cast.ts';
import { openReplay } from '../replay/openReplay.ts';
import type { Content } from '../scripts/content.ts';
import { castOf, checksum, newMatch, playAgain, practiceMatchSchema } from './match.ts';

const setup = { seed: '000004', opponent: 'sentry' } as const;
const { hunter, sentry } = builtInPrograms;
const text = (typed: string): Content => ({ type: 'text', text: typed });
const run = (content: Content, chosen: Parameters<typeof newMatch>[2] = setup) =>
  newMatch('a', { name: 'Mine', content }, chosen)?.match ?? null;

/** Published values of 32-bit FNV-1a. */
it.each([
  ['', '811c9dc5'],
  ['a', 'e40c292c'],
  ['foobar', 'bf9cf968'],
])('the checksum of %j is the published one', (value, expected) => {
  expect(checksum(value)).toBe(expected);
});

describe('a practice match', () => {
  for (const { id } of builtInBots) {
    it(`has the player as bot A and ${id} as bot B`, () => {
      const match = run({ type: 'blocks', program: hunter }, { ...setup, opponent: id });
      const scripts = { A: hunter, B: builtInPrograms[id] };
      const expected = playMatch({ map: arena1, seed: setup.seed, scripts });
      expect(match && playAgain(match)).toEqual(expected);
      expect(match?.checksum).toMatch(/^[\da-f]{8}$/);
      expect(match?.engineVersion).toBe(ENGINE_VERSION);
    });
  }

  it('shows the player’s own script and the built-in bot’s', () => {
    const match = run(text(builtInBots[2].text));
    const played = match && playAgain(match);
    if (!played) throw new Error('The match can’t be played.');
    const cast = castOf(match, new Set());
    expect(cast).toEqual({
      names: { A: 'Mine', B: 'Sentry' },
      you: 'A',
      builtIn: { B: 'sentry' },
    });
    expect([mayReveal(cast, 'A'), mayReveal(cast, 'B')]).toEqual([true, true]);
    const { log, traces } = played;
    const { replay, problem } = openReplay(log, { traces, cast, script: match.script });
    expect(problem).toBeNull();
    expect(replay?.scripts.A?.own).toEqual(match.script);
    expect(replay?.scripts.B?.own).toBeNull();
  });

  it('keeps the script as it ran, exactly', () => {
    const typed = '# é 🤖\r\n\tmove # </script>\r';
    const match = run(text(typed));
    expect(match?.script).toEqual({ id: 'a', content: { type: 'text', text: typed } });
    // A draft that couldn't be read isn't part of what ran.
    const lost = run({ type: 'blocks', program: sentry, lostDraft: { secret: 1 } });
    expect(lost?.script.content).toEqual({ type: 'blocks', program: sentry });
    for (const made of [match, lost]) expect(practiceMatchSchema.parse(made)).toEqual(made);
  });

  it.each<[string, Content]>([
    ['an error', text('mvoe')],
    ['too much text', text(`move #${'x'.repeat(10_240)}`)],
    ['only a comment', text('# move')],
    ['no blocks', { type: 'blocks', program: { astVersion: 1, body: [] } }],
    ['unfinished blocks', { type: 'blocks', program: hunter, draft: { version: 1, pieces: [] } }],
  ])('isn’t played if the script has %s', (_, content) => {
    expect(run(content)).toBeNull();
  });

  it('isn’t shown if it would come out differently now', () => {
    const match = run({ type: 'blocks', program: hunter });
    if (!match) throw new Error('The match can’t be played.');
    expect(playAgain({ ...match, name: 'Renamed' })).not.toBeNull();
    // As if a bot, the player's script or the engine had changed since.
    expect(playAgain({ ...match, opponent: 'charger' })).toBeNull();
    expect(playAgain({ ...match, seed: '000005' })).toBeNull();
    expect(playAgain({ ...match, script: { id: 'a', content: text('move') } })).toBeNull();
    expect(playAgain({ ...match, script: { id: 'a', content: text('mvoe') } })).toBeNull();
    expect(playAgain({ ...match, checksum: checksum('') })).toBeNull();
    // Another version of the engine, whether the game has it or not.
    for (const engineVersion of ['1.0.0', '9.9.9']) {
      expect(playAgain({ ...match, engineVersion })).toBeNull();
    }
  });
});
