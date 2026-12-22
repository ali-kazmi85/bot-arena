import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Statement } from '../src/index.ts';

const fixtures = join(import.meta.dirname, '../fixtures');

export const fixtureFiles = readdirSync(fixtures).filter((name) => name.endsWith('.json'));

/** A fixture as it is on disk, before any schema has seen it. */
export function readFixture(name: string): unknown {
  return JSON.parse(readFileSync(join(fixtures, name), 'utf8'));
}

const prd = readFileSync(join(import.meta.dirname, '../../../docs/Bot Arena PRD.md'), 'utf8');

/** The code block that follows `heading` in the PRD. */
export function prdExample(heading: string): string {
  const block = prd.split(`\n### ${heading}\n`)[1]?.match(/```\w*\n([\s\S]*?)```/)?.[1];
  if (block === undefined) throw new Error(`The PRD has no example under "${heading}".`);
  return block;
}

/** A repeatable random source (mulberry32). Returns whole numbers from 0 up to `limit`. */
export function randomFrom(seed: number): (limit: number) => number {
  let state = seed;
  return (limit) => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % limit;
  };
}

/** Numbers every node from 1 in reading order. Changes `body` and returns it as a program. */
export function program(body: Statement[]) {
  let id = 0;
  const visit = (statements: Statement[]) => {
    for (const statement of statements) {
      statement.id = id += 1;
      if (statement.type === 'loop') visit(statement.body);
      if (statement.type !== 'if') continue;
      for (const branch of statement.branches) {
        branch.condition.id = id += 1;
        visit(branch.body);
      }
      visit(statement.else ?? []);
    }
  };
  visit(body);
  return { astVersion: 1, body };
}

export const move = (): Statement => ({ id: 0, type: 'move' });
export const loop = (body: Statement[], count: number | null = null): Statement => ({
  id: 0,
  type: 'loop',
  count,
  body,
});
export const when = (body: Statement[], otherwise: Statement[] | null = null): Statement => ({
  id: 0,
  type: 'if',
  branches: [{ condition: { id: 0, sensor: 'scan', value: 'enemy' }, body }],
  else: otherwise,
});
