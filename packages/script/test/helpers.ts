import type { Program, Statement } from '@bot-arena/contracts';
import { parseScript } from '../src/index.ts';
import type { Point, Problem, Range } from '../src/index.ts';

export type Random = (limit: number) => number;

export const times = <T>(count: number, make: (index: number) => T) =>
  Array.from({ length: count }, (_, index) => make(index));

/** A repeatable random source (mulberry32). Returns whole numbers from 0 up to `limit`. */
export function randomFrom(seed: number): Random {
  let state = seed;
  return (limit) => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % limit;
  };
}

export function pick<T>(random: Random, items: readonly T[]): T {
  const item = items[random(items.length)];
  if (item === undefined) throw new Error('Nothing to pick from.');
  return item;
}

/** The script in `03-text-editor.png`. */
export const designScript = `# Hunter, second try
loop {
  if scan is enemy {
    shoot
  } else if scan is wall {
    turn right
    mvoe
  } else if radar is left {
    turn left
  } else if radar is right {
    turn right
  } else if radar is behind {
    turn right
  } else {
    move
  }
}
turn left`;

export const hunter = designScript
  .replace('mvoe', 'move')
  .replace('# Hunter, second try\n', '')
  .replace('\nturn left', (found, at: number) => (at > 200 ? '' : found));

/** A problem as "line:column message". */
export const brief = ({ start, message }: Problem) => `${start.line}:${start.column} ${message}`;

export const errorsIn = (text: string) => parseScript(text).errors.map(brief);
export const warningsIn = (text: string) => parseScript(text).warnings.map(brief);

/** Where a point is in the text, worked out from the documented meaning of lines and columns. */
export function offsetOf(text: string, { line, column }: Point): number {
  const breaks = [...text.matchAll(/\r\n|\r|\n/g)].map(
    ({ 0: found, index }) => index + found.length,
  );
  return ([0, ...breaks][line - 1] ?? NaN) + column - 1;
}

export const textAt = (text: string, { start, end }: Range) =>
  text.slice(offsetOf(text, start), offsetOf(text, end));

/** Applies a problem's suggestion, as the editor's one-click fix will. */
export function fix(text: string, problem: Problem | undefined): string {
  if (typeof problem?.suggestion !== 'string') throw new Error('There is no suggestion.');
  const { start, end, suggestion } = problem;
  return text.slice(0, offsetOf(text, start)) + suggestion + text.slice(offsetOf(text, end));
}

/** A random script, numbered in reading order. It can be over the node limit. */
export function randomProgram(random: Random, depth: number, width = 4): Program {
  let id = 0;
  const body = (left: number): Statement[] =>
    times(random(width), (): Statement => {
      const kind = random(left > 0 ? 6 : 3);
      id += 1;
      const own = id;
      if (kind === 0) return { id: own, type: 'move' };
      if (kind === 1) return { id: own, type: 'shoot' };
      if (kind === 2) return { id: own, type: 'turn', direction: pick(random, ['left', 'right']) };
      if (kind === 3) return { id: own, type: 'loop', count: null, body: body(left - 1) };
      if (kind === 4) return { id: own, type: 'loop', count: 1 + random(99), body: body(left - 1) };
      const branches = times(1 + random(3), () => {
        id += 1;
        const condition = random(2)
          ? {
              id,
              sensor: 'scan' as const,
              value: pick(random, ['enemy', 'wall', 'energy', 'empty'] as const),
            }
          : {
              id,
              sensor: 'radar' as const,
              value: pick(random, ['ahead', 'behind', 'left', 'right'] as const),
            };
        return { condition, body: body(left - 1) };
      });
      return { id: own, type: 'if', branches, else: random(2) ? body(left - 1) : null };
    });
  return { astVersion: 1, body: body(depth) };
}

/** The words and braces of a script. */
export function wordsOf(statements: Statement[]): string[] {
  const block = (body: Statement[]) => ['{', ...wordsOf(body), '}'];
  return statements.flatMap((statement) => {
    if (statement.type === 'turn') return ['turn', statement.direction];
    if (statement.type === 'loop') {
      const count = statement.count === null ? [] : [String(statement.count)];
      return ['loop', ...count, ...block(statement.body)];
    }
    if (statement.type !== 'if') return [statement.type];
    const branches = statement.branches.flatMap(({ condition, body }, index) => [
      ...(index === 0 ? ['if'] : ['else', 'if']),
      ...[condition.sensor, 'is', condition.value, ...block(body)],
    ]);
    return [...branches, ...(statement.else ? ['else', ...block(statement.else)] : [])];
  });
}

/** Every node with its ID and its own words, in reading order. */
export function nodesOf(statements: Statement[]): { id: number; words: string[] }[] {
  return statements.flatMap((statement) => {
    const node = { id: statement.id, words: wordsOf([statement]) };
    if (statement.type === 'loop') return [node, ...nodesOf(statement.body)];
    if (statement.type !== 'if') return [node];
    const branches = statement.branches.flatMap(({ condition, body }) => [
      { id: condition.id, words: [condition.sensor, 'is', condition.value] },
      ...nodesOf(body),
    ]);
    return [node, ...branches, ...nodesOf(statement.else ?? [])];
  });
}

const GAPS = [' ', '\n', '\r\n', '\r', '\t', '\n\n  ', '\u00a0', ' # é 🤖 } else {\n', '#\r\n'];

/** Joins words with random spacing and comments, and sometimes nothing next to a brace. */
export function layOut(words: string[], random: Random): string {
  return words
    .map((word, index) => {
      const touchesBrace = /[{}]/.test(word + (words[index + 1] ?? '{'));
      return word + (touchesBrace && random(3) === 0 ? '' : pick(random, GAPS));
    })
    .join('');
}
