import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { builtInBots, CHALLENGE_STARTS, findRival, parseScript, rivals } from '@bot-arena/script';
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
    ['patrol', 'Turning Charger', 9],
    ['collector', 'Sidestepping Hunter', 6],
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

describe('the hints', () => {
  const [charger, sentry, hunter] = builtInBots.map(({ text }) => text) as [string, string, string];
  /** Changes one place of a script, which has to be there exactly once. */
  const edit = (text: string, from: string, to: string) => {
    expect(text.split(from)).toHaveLength(2);
    return text.replace(from, to);
  };
  const chance = (id: RivalId, text: string) => {
    const bot = { name: 'Edited', change: '', text };
    const { challenges, reached } = climb(bot, rivalOf(id), seeds.slice(0, 1000));
    return reached / challenges;
  };
  const branch = (when: string, ...actions: string[]) =>
    [`} else if ${when} {`, ...actions.map((action) => `  ${action}`), '} '].join('\n    ');
  const END = '} else {';
  const LAST_MOVE = '} else {\n    move';
  const waiting = edit(hunter, LAST_MOVE, '} else {\n    shoot');
  const watchful = example('Watchful Sentry').text;
  const turning = example('Turning Charger').text;
  const aheadFirst = (text: string) =>
    edit(text, 'loop {\n  if ', 'loop {\n  if radar is ahead {\n    shoot\n  } else if ');

  it('Patrol’s says when: while radar says ahead', () => {
    expect(rivalOf('patrol').hint).toMatch(
      /radar says it’s ahead, shoot instead of walking or turning/,
    );
  });

  // Where a player is most likely to put it.
  const lone = (when: string, ...actions: string[]) =>
    `  if ${when} {\n${actions.map((action) => `    ${action}\n`).join('')}  }\n`;
  const first = (text: string, block: string) => edit(text, 'loop {\n', `loop {\n${block}`);
  const last = (text: string, block: string) => `${text.slice(0, -1)}${block}}`;
  const shoots = lone('radar is ahead', 'shoot');
  it.each([
    ['Hunter: its last move is shoot', waiting],
    ['Hunter: its last move is gone', edit(hunter, LAST_MOVE, '} else {')],
    ['Hunter: neither move is left', hunter.replaceAll('move', 'shoot')],
    ['Hunter: a branch at the start', aheadFirst(hunter)],
    [
      'Hunter: a branch before left',
      edit(
        hunter,
        '} else if radar is left {',
        `${branch('radar is ahead', 'shoot')}else if radar is left {`,
      ),
    ],
    [
      'Hunter: a branch at the end',
      edit(hunter, END, `${branch('radar is ahead', 'shoot')}else {`),
    ],
    [
      'Hunter: an if of its own, without the last move',
      first(edit(hunter, LAST_MOVE, END), shoots),
    ],
    [
      'Sentry: an if inside its else',
      edit(
        sentry,
        'turn right',
        'if radar is ahead {\n      shoot\n    } else {\n      turn right\n    }',
      ),
    ],
    ['Sentry: a branch at the start', aheadFirst(sentry)],
    [
      'Sentry: a branch at the end',
      edit(sentry, END, `${branch('radar is ahead', 'shoot')}else {`),
    ],
  ])('Patrol’s is enough, %s', (_, text) => {
    expect(chance('patrol', text)).toBeGreaterThan(0.8);
  });

  it('Patrol’s rules out the change that doesn’t work: that move comes after a wall', () => {
    expect(chance('patrol', edit(hunter, 'turn right\n    move', 'turn right\n    shoot'))).toBe(0);
  });

  // Then the bot still walks or turns afterwards. The page has one more sentence for these scripts.
  it.each([
    ['Sentry, at the start', first(sentry, shoots)],
    ['Sentry, at the end', last(sentry, shoots)],
    [
      'Sentry, before it turns',
      edit(sentry, 'turn right', 'if radar is ahead {\n      shoot\n    }\n    turn right'),
    ],
    ['Hunter, at the start', first(hunter, shoots)],
    ['Hunter, at the end', last(hunter, shoots)],
    ['Charger, at the start', first(charger, shoots)],
    ['Charger, at the end', last(charger, shoots)],
  ])('an if beside the rest isn’t enough for Patrol: %s', (_, text) => {
    expect(chance('patrol', text)).toBeLessThan(0.25);
  });

  it('Charger needs the page’s other sentence too: turning left', () => {
    const waits = edit(charger, 'ahead {\n    move', 'ahead {\n    shoot');
    expect(waits).toBe(example('Waiting Charger').text);
    expect(chance('patrol', waits)).toBeLessThan(0.5);
    expect(
      chance('patrol', edit(waits, END, `${branch('radar is left', 'turn left')}else {`)),
    ).toBeGreaterThan(0.8);
  });

  it('Collector’s says when, and in which order', () => {
    expect(rivalOf('collector').hint).toMatch(
      /radar says it’s on your left, .*one step first and then turn left/,
    );
  });

  // From each bot that Patrol's hint leads to.
  it.each([
    ['Waiting Hunter', edit(waiting, 'turn left', 'move\n    turn left')],
    [
      'Hunter with a branch at the start',
      edit(aheadFirst(hunter), 'turn left', 'move\n    turn left'),
    ],
    [
      'Hunter without a move',
      edit(hunter.replaceAll('move', 'shoot'), 'turn left', 'move\n    turn left'),
    ],
    ['Turning Charger', edit(turning, 'left {\n    turn left', 'left {\n    move\n    turn left')],
    [
      'Watchful Sentry',
      edit(watchful, END, `${branch('radar is left', 'move', 'turn left')}else {`),
    ],
    [
      'Waiting Hunter, with an if of its own at the start',
      first(waiting, lone('radar is left', 'move', 'turn left')),
    ],
    [
      'Waiting Hunter, with one at the end',
      last(waiting, lone('radar is left', 'move', 'turn left')),
    ],
  ])('Collector’s is enough for one that beats Patrol: %s', (_, text) => {
    expect(chance('collector', text)).toBeGreaterThan(0.55);
  });

  it.each([
    ['an if at the start', first(watchful, lone('radar is left', 'move', 'turn left'))],
    ['an if at the end', last(watchful, lone('radar is left', 'move', 'turn left'))],
    [
      'the step after the turn',
      edit(watchful, END, `${branch('radar is left', 'turn left', 'move')}else {`),
    ],
  ])('Watchful Sentry needs it as an else if, in that order, and not %s', (_, text) => {
    expect(chance('collector', text)).toBeLessThan(0.5);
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
