import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CHALLENGE_STARTS, findRival, parseScript, rivals } from '@bot-arena/script';
import type { RivalId } from '@bot-arena/script';
import { describe, expect, it } from 'vitest';
import { exampleBots } from '../src/rival-examples.ts';
import { climb, climbRow, describeClimb } from '../src/rivals.ts';
import { seedList } from '../src/tournament.ts';
import { newFolder, runHere } from './helpers.ts';

function rivalOf(id: RivalId) {
  const rival = findRival(id);
  if (!rival) throw new Error(`There is no rival ${id}.`);
  return rival;
}
function example(name: string) {
  const bot = exampleBots.find((other) => other.name === name);
  if (!bot) throw new Error(`There is no example ${name}.`);
  return bot;
}
const doc = readFileSync(resolve(import.meta.dirname, '../../../docs/balance.md'), 'utf8');
const [, tables = ''] = /<!-- rivals -->\n([^]*)\n<!-- end of rivals -->/.exec(doc) ?? [];
const seeds = seedList('000000', 500 * CHALLENGE_STARTS);

it('the examples are the three starters and at least three edited bots, without problems', () => {
  expect(exampleBots.length).toBeGreaterThanOrEqual(6);
  expect(exampleBots.slice(0, 3).map(({ name }) => name)).toEqual(['Charger', 'Sentry', 'Hunter']);
  expect(new Set(exampleBots.map(({ text }) => text)).size).toBe(exampleBots.length);
  for (const { text } of exampleBots) {
    expect(parseScript(text)).toMatchObject({ errors: [], warnings: [] });
  }
});

describe('the targets', () => {
  // The seeds are fixed, so these are the same ten challenges every time.
  it.each([
    ['patrol', 'Waiting Hunter', 9],
    ['patrol', 'Watchful Sentry', 8],
    ['collector', 'Stepper', 5],
    ['prowler', 'Stepper', 5],
  ] as const)('%s can be beaten by %s, in at least %i of ten tries', (id, name, least) => {
    const { challenges, reached } = climb(example(name), rivalOf(id), seeds.slice(0, 100));
    expect(challenges).toBe(10);
    expect(reached).toBeGreaterThanOrEqual(least);
  });

  it.each(['Charger', 'Sentry', 'Hunter'])('%s, unedited, rarely reaches the first one', (name) => {
    const { challenges, reached } = climb(example(name), rivals[0], seeds.slice(0, 2000));
    expect(challenges).toBe(200);
    expect(reached / challenges).toBeLessThan(0.1);
  });

  it('get harder to reach: the best example has a smaller chance each time', () => {
    const best = tables
      .split('\n### ')
      .slice(1)
      .map((table) =>
        Math.max(
          ...[...table.matchAll(/\*\*([\d.]+)%\*\* \|/g)].map(([, chance]) => Number(chance)),
        ),
      );
    expect(best).toHaveLength(rivals.length);
    expect(best).toEqual([...best].sort((a, b) => b - a));
    expect(Math.min(...best)).toBeGreaterThan(50);
  });
});

it('a challenge counts as reached from exactly the target', () => {
  const ten = seedList('8f3a2c', CHALLENGE_STARTS);
  const { wins } = climb(example('Stepper'), rivals[0], ten);
  const reachedWith = (target: number) =>
    climb(example('Stepper'), { ...rivals[0], target } as (typeof rivals)[0], ten).reached;
  expect([wins - 1, wins, wins + 1].map(reachedWith)).toEqual([1, 1, 0]);
});

describe('docs/balance.md', () => {
  it('has the tables for the present rivals, targets, examples, seeds, map and engine', () => {
    expect(tables.split('\n')[0]).toBe(describeClimb('000000', seeds));
  });

  it.each([
    ['patrol', 'Waiting Hunter'],
    ['collector', 'Hunter'],
    ['prowler', 'Stepper'],
  ] as const)('has what the command prints for %s and %s', (id, name) => {
    const rival = rivalOf(id);
    const [, table = ''] = tables.split(`### ${rival.name}: win ${rival.target} of 10`);
    const row = climbRow(name, climb(example(name), rival, seeds));
    const [own = ''] = table.split('\n### ');
    expect(own.split('\n')).toContain(row);
  });
});

it('the command prints a table for each rival, and the same each time', async () => {
  const first = await runHere(['rivals', '--challenges', '2'], newFolder());
  expect(first).toMatchObject({ status: 0, stderr: '' });
  for (const { name } of rivals) expect(first.stdout).toContain(`### ${name}: win `);
  expect(first.stdout.match(/^\| Stepper \|/gm)).toHaveLength(rivals.length);
  expect(await runHere(['rivals', '--challenges', '2'], newFolder())).toEqual(first);
  const other = await runHere(['rivals', '--challenges', '2', '--seed', '00002a'], newFolder());
  expect(other.stdout).not.toBe(first.stdout);
  const refused = await runHere(['rivals', '--challenges', '0'], newFolder());
  expect(refused.stderr).toContain('--challenges must be a whole number from 1 to 5000');
});
