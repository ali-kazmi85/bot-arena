// Which scripts and traces a replay may show, and what it takes for one.
import {
  arena1,
  MAX_NODES,
  measureProgram,
  type BotId,
  type Program,
  type TraceStep,
} from '@bot-arena/contracts';
import { matchFixtures } from '@bot-arena/contracts/fixtures';
import { builtInBots, builtInPrograms, formatProgram, parseScript } from '@bot-arena/script';
import { describe, expect, it } from 'vitest';
import { playMatch } from '../../../../packages/engine/src/index.ts';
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
  expect(a?.nodes).toEqual(b?.nodes);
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

describe('a bot that is wrongly marked as built-in', () => {
  const parse = (typed: string): Program => {
    const { program } = parseScript(typed);
    if (!program) throw new Error('The script has errors.');
    return program;
  };
  const { hunter, sentry } = builtInPrograms;
  const play = (rival: Program, seed = '000004') =>
    playMatch({ map: arena1, seed, scripts: { A: hunter, B: rival } });
  const own = { id: 'x', content: { type: 'blocks', program: hunter } };
  const seen = (match: ReturnType<typeof play>, cast: Partial<Cast>) => {
    const { replay, problem } = openReplay(match.log, {
      cast: { names, ...cast },
      traces: match.traces,
      script: own,
    });
    const { traces: kept = {}, scripts: read = {} } = replay ?? {};
    return [Object.keys(kept).join(''), Object.keys(read).join(''), problem];
  };

  /** Close to Sentry, each in another way. */
  const rivals: [string, string, string?][] = [
    ['only moves', 'loop { move }'],
    ['uses radar', 'loop { if radar is ahead { shoot } else { turn right } }'],
    ['asks for something else', 'loop { if scan is wall { shoot } else { turn right } }'],
    ['answers the other way', 'loop { if scan is enemy { turn right } else { shoot } }'],
    ['turns the other way', 'loop { if scan is enemy { shoot } else { turn left } }'],
    ['moves instead', 'loop { if scan is enemy { shoot } else { move } }'],
    ['has nothing to do at the end', 'loop 9 { if scan is empty { shoot } else { turn right } }'],
    ['is another built-in bot', formatProgram(hunter).text],
    // It shoots in this match, and then starts a turn where Sentry can't.
    ['turns after a shot', 'loop { if scan is enemy { shoot } turn right }'],
    ['ends', 'loop 99 { if scan is enemy { shoot } else { turn right } }', '000000'],
    ['only repeats', 'loop { }'],
    ['only repeats inside', 'loop { loop { } }'],
    ['is empty', ''],
  ];
  it.each(rivals)(
    'shows nothing of it, and says nothing, if it %s',
    (_, typed, seed = '000004') => {
      const match = play(parse(typed), seed);
      expect(match.traces.B).not.toEqual(play(sentry, seed).traces.B);
      expect(seen(match, { you: 'A', builtIn: { B: 'sentry' } })).toEqual(['A', 'A', null]);
      // Without a bot of the viewer's own, and with only one of the marks wrong.
      expect(seen(match, { builtIn: { A: 'hunter', B: 'sentry' } })).toEqual(['A', 'A', null]);
      expect(seen(match, { builtIn: { A: 'charger', B: 'sentry' } })).toEqual(['', '', null]);
    },
  );

  it.each(['nobody', 'Sentry', '', 'constructor', '__proto__', null, 0, {}])(
    'takes %j for no built-in bot at all',
    (id) => {
      const builtIn = { B: id } as unknown as Cast['builtIn'];
      expect(seen(play(sentry), { you: 'A', builtIn })).toEqual(['A', 'A', null]);
    },
  );

  it.each<[string, unknown]>([
    ['broken', 'broken'],
    ['missing', undefined],
    ['for the other bot', play(sentry).traces.A],
  ])('says nothing about its trace if that is %s', (_, trace) => {
    const { log: played, traces: kept } = play(sentry);
    const opened = openReplay(played, {
      cast: { names, you: 'A', builtIn: { B: 'sentry' } },
      traces: { A: kept.A, B: trace },
      script: own,
    });
    expect(opened.problem).toBeNull();
    expect(Object.keys(opened.replay?.traces ?? {})).toEqual(['A']);
  });

  it('shows nothing of it if only the kind of sensor is another', () => {
    const idler = parse('move');
    const match = playMatch({ map: arena1, seed: '000004', scripts: { A: idler, B: sentry } });
    const { B } = match.traces;
    // Sentry never saw the other bot here, so any other answer leads to the same steps.
    expect(match.log.turns.some(({ events }) => events.some(({ type }) => type === 'shot'))).toBe(
      false,
    );
    const turns = B.turns.map(({ turn, steps }) => ({
      turn,
      steps: steps.map((step) =>
        'sensor' in step ? { node: step.node, sensor: 'radar', result: 'ahead' } : step,
      ),
    }));
    const open = (trace: unknown) =>
      openReplay(match.log, { cast: { names, builtIn: { B: 'sentry' } }, traces: { B: trace } });
    expect(Object.keys(open(B).replay?.traces ?? {})).toEqual(['B']);
    expect(open({ ...B, turns })).toMatchObject({
      replay: { traces: {}, scripts: {} },
      problem: null,
    });
    expect(Object.keys(open({ ...B, turns }).replay?.traces ?? {})).toEqual([]);
  });

  it('has turns that end with their action', () => {
    const spinner = parse('loop { turn right }');
    const { log: played, traces: kept } = play(spinner);
    const { turns } = kept.B;
    // It does the same on every turn, so the log fits it even if one goes on after its action.
    const longer = turns.map(({ turn, steps }, index) => {
      const later = turns[index + 1]?.steps ?? steps;
      return { turn, steps: index === 0 ? [...steps, ...later] : later };
    });
    const script = { id: 'x', content: { type: 'blocks', program: spinner } };
    const open = (given: object) =>
      openReplay(played, { cast: { names, you: 'B' }, traces: { B: given }, script });
    expect(open(kept.B).problem).toBeNull();
    expect(open({ ...kept.B, turns: longer }).problem).toMatch(/^The script doesn’t fit/);
  });

  it('has a sensor reading on each condition, and only there', () => {
    const { log: played, traces: kept } = play(sentry);
    const reading = { sensor: 'radar', result: 'ahead' } as const;
    /** The trace with the steps of one node changed, on every turn. */
    const changed = (node: number, change: (step: TraceStep) => object) => ({
      ...kept.B,
      turns: kept.B.turns.map(({ turn, steps }) => ({
        turn,
        steps: steps.map((step) => (step.node === node ? change(step) : step)),
      })),
    });
    const open = (trace: unknown) => {
      const cast = { names, builtIn: { B: 'sentry' as const } };
      return Object.keys(openReplay(played, { cast, traces: { B: trace } }).replay?.traces ?? {});
    };
    // Sentry is a loop (1) with an `if` (2) whose condition (3) leads to a shot (4) or a turn (5).
    expect(open(changed(3, (step) => step))).toEqual(['B']);
    expect(open(changed(1, (step) => ({ ...step, ...reading })))).toEqual([]);
    expect(open(changed(5, (step) => ({ ...step, ...reading })))).toEqual([]);
    expect(open(changed(3, ({ node }) => ({ node })))).toEqual([]);

    // The very last step of the match is a condition, so no later step shows that it has no reading.
    const checker = parse('move loop { if scan is enemy { shoot } }');
    const match = playMatch({
      map: arena1,
      seed: '000004',
      scripts: { A: parse('move'), B: checker },
    });
    const { turns } = match.traces.B;
    const script = { id: 'x', content: { type: 'blocks', program: checker } };
    const openOwn = (trace: object) =>
      openReplay(match.log, { cast: { names, you: 'B' }, traces: { B: trace }, script }).problem;
    const { turn = 0, steps = [] } = turns.at(-1) ?? {};
    expect([turn, steps.length, steps.at(-1)]).toMatchObject([
      200,
      100,
      { node: 4, sensor: 'scan' },
    ]);
    expect(openOwn(match.traces.B)).toBeNull();
    const last = { turn, steps: [...steps.slice(0, -1), { node: 4 }] };
    expect(openOwn({ ...match.traces.B, turns: [...turns.slice(0, -1), last] })).toMatch(
      /^The script doesn’t fit/,
    );
  });

  it('is told when it’s the player’s own script that doesn’t fit, as before', () => {
    const match = playMatch({ map: arena1, seed: '000004', scripts: { A: sentry, B: sentry } });
    const all = { you: 'A', builtIn: { A: 'sentry', B: 'sentry' } } as const;
    const message = 'The script doesn’t fit this match, so it isn’t shown.';
    expect(seen(match, all)).toEqual(['AB', 'B', message]);
  });

  it('never happens to a real one, or to the player’s own', () => {
    const ids = ['charger', 'sentry', 'hunter'] as const;
    for (let seed = 0; seed < 30; seed += 1) {
      for (const A of ids) {
        for (const B of ids) {
          const played = playMatch({
            map: arena1,
            seed: (seed * 7919).toString(16).padStart(6, '0'),
            scripts: { A: builtInPrograms[A], B: builtInPrograms[B] },
          });
          expect(seen(played, { builtIn: { A, B } })).toEqual(['AB', 'AB', null]);
        }
      }
    }
    for (const match of Object.values(matchFixtures)) {
      for (const you of ['A', 'B'] satisfies BotId[]) {
        const script = { id: 'x', content: { type: 'blocks', program: match.scripts[you] } };
        const opened = openReplay(match.log, {
          cast: { names, you },
          traces: match.traces,
          script,
        });
        expect(opened.problem).toBeNull();
        expect(Object.keys(opened.replay?.scripts ?? {})).toEqual([you]);
      }
    }
  });
});
