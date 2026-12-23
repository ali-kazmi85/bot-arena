import type { Statement } from '@bot-arena/contracts';
import { describe, expect, it } from 'vitest';
import { parseScript } from '../src/index.ts';
import { errorsIn, layOut, randomFrom, randomProgram, warningsIn, wordsOf } from './helpers.ts';

const above = 'This never runs, because the loop above repeats forever.';
const inner = (line: number) =>
  `This never runs, because the loop on line ${line} repeats forever.`;
const branches = (where: string) =>
  `This never runs, because every branch of the “if” ${where} has a loop that repeats forever.`;

describe('code that can never run', () => {
  it.each<[name: string, script: string, warnings: string[]]>([
    ['after an endless loop', 'loop { move }\nshoot', [`2:1 ${above}`]],
    ['after an empty endless loop', 'loop { }\nshoot', [`2:1 ${above}`]],
    [
      'once for everything in the same block',
      'loop { move }\nshoot\nmove\nloop { }\nmove',
      [`2:1 ${above}`],
    ],
    [
      'once for a dead block and what is in it',
      'loop { }\nloop {\n  loop { }\n  move\n}\nmove',
      [`2:1 ${above}`],
    ],
    [
      'after nested endless loops, in each block',
      'loop {\n  loop {\n    loop { move }\n    shoot\n  }\n  shoot\n}\nshoot',
      [`4:5 ${above}`, `6:3 ${above}`, `8:1 ${above}`],
    ],
    [
      'after a counted loop that never finishes',
      'loop 5 {\n  loop 2 {\n    loop { move }\n  }\n}\nshoot',
      [`6:1 ${inner(3)}`],
    ],
    [
      'after an if whose every branch is endless',
      'if scan is wall {\n  loop { }\n} else if scan is enemy {\n  loop 2 { loop { } }\n} else {\n  loop { }\n}\nmove',
      [`8:1 ${branches('above')}`],
    ],
    [
      'after a counted loop around such an if',
      'loop 5 {\n  if scan is wall { loop { } } else { loop { } }\n}\nmove',
      [`4:1 ${branches('on line 2')}`],
    ],
    ['inside a branch only', 'if scan is wall {\n  loop { }\n  move\n}\nshoot', [`3:3 ${above}`]],
    ['in an if after an endless loop', 'loop { }\nif scan is wall { move }', [`2:1 ${above}`]],
  ])('%s', (_, script, warnings) => {
    expect(warningsIn(script)).toEqual(warnings);
    expect(parseScript(script).program).not.toBeNull();
  });

  it.each([
    ['after a counted loop', 'loop 99 { move } shoot'],
    ['after an if without an else', 'if scan is wall { loop { } } move'],
    [
      'after an if with one branch that finishes',
      'if scan is wall { loop { } } else if scan is enemy { } else { loop { } } move',
    ],
    ['after an if whose else finishes', 'if scan is wall { loop { } } else { move } move'],
    ['in the next branch', 'if scan is wall { loop { } } else { move }'],
    ['at the end', 'move loop { shoot } # done'],
    // A bot can run out of instructions between the two checks, and look again next turn.
    ['when a condition is repeated', 'if scan is wall { move } else if scan is wall { shoot }'],
  ])('does not include code %s', (_, script) => {
    expect(warningsIn(script)).toEqual([]);
    expect(errorsIn(script)).toEqual([]);
  });

  it('is not guessed at after a loop with an error', () => {
    for (const script of [
      'loop x { move } shoot',
      'lop { move } shoot',
      'whlie { loop { } } shoot',
    ]) {
      expect(parseScript(script).errors).toHaveLength(1);
      expect(warningsIn(script)).toEqual([]);
    }
  });

  it('is not marked twice when it starts with a misspelled command', () => {
    const script = 'loop { }\nmvoe';
    expect(errorsIn(script)).toEqual(['2:1 “mvoe” isn’t a command. Did you mean “move”?']);
    expect(warningsIn(script)).toEqual([]);
  });

  it('is not guessed at when the braces do not match', () => {
    // The first “}” too many closes the loop early.
    const script = 'loop { if scan is wall { shoot } } move }';
    expect(errorsIn(script)).toEqual(['1:41 This “}” has no “{” to close.']);
    expect(warningsIn(script)).toEqual([]);
  });

  it('is listed at most 20 times', () => {
    const script = 'if scan is wall {\n loop { }\n move }\n'.repeat(30);
    expect(parseScript(script).program).not.toBeNull();
    expect(warningsIn(script)).toHaveLength(20);
  });
});

/**
 * The first statement of each stretch that can never run, by ID. It follows every path the rules
 * allow through the script, taking any branch and any number of iterations.
 */
function unreachable(body: Statement[]): number[] {
  const paths = new Map<string, string[]>();
  /** Links a list of statements that continues at `next`, and returns where it starts. */
  const link = (statements: Statement[], next: string): string =>
    statements.reduceRight((after, statement) => {
      const here = String(statement.id);
      if (statement.type === 'loop') {
        const passed = `${here} passed`;
        const start = link(statement.body, passed);
        paths.set(here, [start]);
        paths.set(passed, statement.count === null ? [start] : [start, after]);
      } else if (statement.type === 'if') {
        const starts = statement.branches.map((branch) => link(branch.body, after));
        paths.set(here, [...starts, link(statement.else ?? [], after)]);
      } else {
        paths.set(here, [after]);
      }
      return here;
    }, next);

  const reached = new Set<string>();
  const waiting = [link(body, 'end')];
  for (let place = waiting.pop(); place !== undefined; place = waiting.pop()) {
    if (reached.has(place)) continue;
    reached.add(place);
    waiting.push(...(paths.get(place) ?? []));
  }

  const found: number[] = [];
  const visit = (statements: Statement[]) => {
    for (const statement of statements) {
      if (!reached.has(String(statement.id))) {
        found.push(statement.id);
        return;
      }
      if (statement.type === 'loop') visit(statement.body);
      if (statement.type !== 'if') continue;
      for (const branch of statement.branches) visit(branch.body);
      visit(statement.else ?? []);
    }
  };
  visit(body);
  return found;
}

it('warns exactly where no path through a generated script leads', () => {
  const random = randomFrom(18);
  let warned = 0;
  let checked = 0;
  for (let i = 0; i < 2000; i += 1) {
    const { body } = randomProgram(random, 4);
    const script = layOut(wordsOf(body), random);
    const { program, positions, warnings } = parseScript(script);
    if (!program) continue; // Over a limit.
    const expected = unreachable(body).map((id) => positions.get(id)?.start);
    expect(
      warnings.map(({ start }) => start),
      script,
    ).toEqual(expected.slice(0, 20));
    warned += expected.length > 0 ? 1 : 0;
    checked += 1;
  }
  expect(checked).toBeGreaterThan(1500);
  expect(warned).toBeGreaterThan(300);
});
