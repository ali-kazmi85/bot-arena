// Which scripts and traces a replay may show, and what it takes for one.
import { MAX_NODES, measureProgram, type BotId } from '@bot-arena/contracts';
import { matchFixtures } from '@bot-arena/contracts/fixtures';
import { builtInBots, builtInPrograms, formatProgram } from '@bot-arena/script';
import { describe, expect, it } from 'vitest';
import type { Cast } from './cast.ts';
import { openReplay } from './openReplay.ts';

const names = { A: 'Secret', B: 'Hunter' };
const { log, traces, scripts } = matchFixtures['full-match'];
/** What a player wrote, unlike any built-in bot. The other bot runs the built-in Hunter script. */
const secret = scripts.A;
const LINES = formatProgram(secret).text.split('\n').length;
const blocks = { id: 'x', content: { type: 'blocks', program: secret } };
const text = { id: 'x', content: { type: 'text', text: formatProgram(secret).text } };

const shown = (cast: Partial<Cast>, given: object = { traces, script: blocks }) => {
  const { replay, problem } = openReplay(log, { cast: { names, ...cast }, ...given });
  return {
    traces: Object.keys(replay?.traces ?? {}).join(''),
    scripts: Object.entries(replay?.scripts ?? {}).map(([bot, { own, lines }]) => {
      return `${bot} ${own ? 'own' : 'built-in'} ${lines.length}`;
    }),
    problem,
  };
};

describe('only the viewer’s own script and the built-in ones are shown', () => {
  it.each<[string, Partial<Cast>, string, string[]]>([
    [
      'the player against a built-in bot',
      { you: 'A', builtIn: { B: 'hunter' } },
      'AB',
      [`A own ${LINES}`, 'B built-in 16'],
    ],
    ['the player against someone else', { you: 'A' }, 'A', [`A own ${LINES}`]],
    ['a visitor, with a built-in bot', { builtIn: { B: 'hunter' } }, 'B', ['B built-in 16']],
    ['a visitor, with two players', {}, '', []],
    ['a visitor, with nothing marked', { you: undefined, builtIn: {} }, '', []],
  ])('%s', (_, cast, tracesShown, scriptsShown) => {
    // Everything is passed in every time, as if by mistake.
    expect(shown(cast)).toEqual({ traces: tracesShown, scripts: scriptsShown, problem: null });
  });

  it('nothing says that something was left out, even if it’s broken', () => {
    const broken = { traces: { A: 'broken', B: { ...traces.A, bot: 'B' } }, script: 'broken' };
    expect(shown({}, broken)).toEqual({ traces: '', scripts: [], problem: null });
  });

  it('a built-in bot’s script is always the game’s, whatever was passed in', () => {
    const { replay } = openReplay(log, {
      cast: { names, builtIn: { B: 'hunter' } },
      traces,
      script: blocks,
    });
    expect(replay?.scripts.B?.lines.join('\n')).toBe(builtInBots[2].text);
    expect(JSON.stringify(replay)).not.toMatch(/loop 99|"count":99/);
  });

  it('nothing of another player is in what the page gets', () => {
    for (const you of ['A', 'B'] satisfies BotId[]) {
      const match = matchFixtures['full-match'];
      const { replay } = openReplay(match.log, { cast: { names, you }, traces: match.traces });
      expect(Object.keys(replay?.traces ?? {})).toEqual([you]);
      expect(replay?.scripts).toEqual({});
    }
  });
});

it('the same script reads the same from blocks and from its own text', () => {
  const cast: Cast = { names, you: 'A' };
  const [a, b] = [blocks, text].map(
    (script) => openReplay(log, { cast, traces, script }).replay?.scripts.A,
  );
  expect(a?.lines).toEqual(b?.lines);
  expect(a?.kinds).toEqual(b?.kinds);
  // A condition's place in the player's text is further along the line of its `if`.
  const linesOf = (script = a) =>
    [...(script?.places ?? [])].map(([id, { start }]) => [id, start.line]);
  expect(linesOf(a)).toHaveLength(measureProgram(secret).nodes);
  expect(linesOf(a)).toEqual(linesOf(b));
});

describe('a script that can’t have run in this match', () => {
  const sized = (count: number) => ({
    astVersion: 1,
    body: Array.from({ length: count }, (_, index) => ({ id: index + 1, type: 'move' })),
  });
  const program = (value: unknown) => ({ id: 'x', content: { type: 'blocks', program: value } });
  const typed = (value: unknown) => ({ id: 'x', content: { type: 'text', text: value } });
  it.each<[string, unknown]>([
    ['null', null],
    ['a word', 'move'],
    ['a list', [blocks]],
    ['an empty object', {}],
    ['no ID', { content: blocks.content }],
    ['an ID of a wrong type', { ...blocks, id: 7 }],
    ['an extra field', { ...blocks, owner: 'you' }],
    ['no content', { id: 'x' }],
    ['an unknown type', { id: 'x', content: { type: 'html', text: '<b>' } }],
    ['a draft', { id: 'x', content: { ...blocks.content, draft: {} } }],
    ['no program', program(undefined)],
    ['a later format', program({ ...secret, astVersion: 2 })],
    ['too many nodes', program(sized(MAX_NODES + 1))],
    ['another script', program(builtInPrograms.hunter)],
    ['a script that ends too soon', program(sized(1))],
    ['an empty script', program(sized(0))],
    ['text of a wrong type', typed(['move'])],
    ['text with an error', typed(`${text.content.text} }`)],
    ['blank text', typed(' \n\t\r\n')],
    ['text that isn’t a script', typed('é🤖 <img src=x>')],
    ['text over the limit', typed(`${text.content.text} # ${'x'.repeat(10_240)}`)],
  ])('is left out, and the player is told: %s', (_, script) => {
    expect(shown({ you: 'A' }, { traces, script })).toEqual({
      traces: 'A',
      scripts: [],
      problem: 'The script doesn’t fit this match, so it isn’t shown.',
    });
  });

  it('isn’t missed if nobody passed one in', () => {
    expect(shown({ you: 'A' }, { traces })).toEqual({ traces: 'A', scripts: [], problem: null });
    expect(shown({ you: 'A' }, { script: blocks })).toEqual({
      traces: '',
      scripts: [],
      problem: null,
    });
  });
});
