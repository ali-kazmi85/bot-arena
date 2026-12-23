import type { Program, TraceStep } from '@bot-arena/contracts';
import { matchFixtures } from '@bot-arena/contracts/fixtures';
import { parseScript } from '@bot-arena/script';
import { describe, expect, it } from 'vitest';
import { ownScript } from './matchScript.ts';
import { ranLines } from './ranLines.ts';

const opened = (content: object) => {
  const script = ownScript({ id: 'x', content });
  if (!script) throw new Error('The script must be valid.');
  return script;
};
const written = (text: string) => opened({ type: 'text', text });
const scan = (node: number, result: 'enemy' | 'wall' | 'energy' | 'empty'): TraceStep => ({
  node,
  sensor: 'scan',
  result,
  x: 0,
  y: 0,
});
const radar = (node: number, result: 'ahead' | 'left'): TraceStep => ({
  node,
  sensor: 'radar',
  result,
});

/** The words that the result points at. */
const wordsAt = (text: string, steps: TraceStep[]) => {
  const { last, ...rest } = ranLines(written(text), steps, true);
  const { start, end } = last?.place ?? {
    start: { line: 1, column: 1 },
    end: { line: 1, column: 1 },
  };
  const words = text.split(/\r\n?|\n/)[start.line - 1]?.slice(start.column - 1, end.column - 1);
  return { words, line: start.line, isAction: last?.isAction, ...rest };
};

it('finds the action on its line, whatever is around it and however lines end', () => {
  for (const newline of ['\n', '\r\n', '\r']) {
    const text = ['# é🤖 <b>', '', 'loop {', '\tturn  left # go', '}'].join(newline);
    const steps = [{ node: 1 }, { node: 1 }, { node: 2 }];
    expect(wordsAt(text, steps)).toEqual({
      words: 'turn  left',
      line: 4,
      isAction: true,
      isAlone: true,
      returned: new Map(),
    });
  }
});

it('tells the words of an action from others on the same line', () => {
  const text =
    'loop { if scan is enemy { shoot } else if radar is left { turn left } else { move } }';
  const steps = [
    { node: 1 },
    { node: 1 },
    { node: 2 },
    scan(3, 'wall'),
    radar(5, 'left'),
    { node: 6 },
  ];
  expect(wordsAt(text, steps)).toEqual({
    words: 'turn left',
    line: 1,
    isAction: true,
    isAlone: false,
    returned: new Map([[1, 'scan wall, radar left']]),
  });
});

describe('what the sensors returned', () => {
  const text = 'loop {\n  if scan is enemy {\n  } else if radar is left {\n  }\n}';
  it('is on the line of each condition that was checked', () => {
    const { returned, last } = ranLines(written(text), [scan(3, 'enemy')], true);
    expect(returned).toEqual(new Map([[2, 'enemy']]));
    expect(last).toMatchObject({ node: 3, isAction: false });
  });

  it('is there once for each answer, however often the line ran', () => {
    const pass = (index: number) => [
      { node: 1 },
      { node: 2 },
      scan(3, (['empty', 'wall', 'empty', 'energy'] as const)[index % 4] ?? 'empty'),
      radar(4, 'ahead'),
    ];
    const steps = Array.from({ length: 25 }, (_, index) => pass(index)).flat();
    expect(steps).toHaveLength(100);
    expect(ranLines(written(text), steps, true).returned).toEqual(
      new Map([
        [2, 'empty, wall, energy'],
        [3, 'ahead'],
      ]),
    );
  });
});

it('has nothing for a turn in which nothing ran', () => {
  expect(ranLines(written(''), [], false)).toEqual({
    last: null,
    isAlone: false,
    returned: new Map(),
  });
});

it('has exactly one action in each turn of every fixture that logs one', () => {
  let actions = 0;
  for (const { log, scripts, traces } of Object.values(matchFixtures)) {
    for (const bot of ['A', 'B'] as const) {
      const script = opened({ type: 'blocks', program: scripts[bot] });
      for (const [index, { events, state }] of log.turns.entries()) {
        const { last } = ranLines(script, traces[bot].turns[index]?.steps ?? [], true);
        const idled = events.some((event) => event.type === 'idle' && event.bot === bot);
        // A destroyed bot logs no idle turn.
        if (state.bots[bot === 'A' ? 0 : 1].health > 0) {
          expect(last?.isAction ?? false).toBe(!idled);
          if (!idled) actions += 1;
        }
      }
    }
  }
  expect(actions).toBeGreaterThan(50);
});

it('places every node of a script on the line that the player sees it on', () => {
  const { program } = parseScript(
    'if radar is left { move } else { loop 3 { turn right shoot } }\nmove',
  );
  const { lines, places, nodes } = opened({ type: 'blocks', program: program as Program });
  const found = [...places].map(([node, { start, end }]) => {
    return `${nodes.get(node)?.kind} ${start.line}: ${lines[start.line - 1]?.slice(start.column - 1, end.column - 1)}`;
  });
  expect(found).toEqual([
    'logic 1: if radar is left {',
    'radar 1: if radar is left {',
    'action 2: move',
    'logic 4: loop 3 {',
    'action 5: turn right',
    'action 6: shoot',
    'action 9: move',
  ]);
});

it('colors no action that the bot was destroyed before it took', () => {
  const steps = [{ node: 1 }];
  expect(ranLines(written('move'), steps, true).last).toMatchObject({ node: 1, isAction: true });
  // It's still the line to edit.
  expect(ranLines(written('move'), steps, false).last).toMatchObject({ node: 1, isAction: false });
});
