// What can be wrong with the address of a match, a trace or a list.
import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { all } from './matchesTest.ts';
import { signInTest } from './signInTest.ts';
import { join } from './versionsTest.ts';

const id = randomUUID();
/** Each as it's written in an address. */
const notIds = [
  ...['', '%20', '0', '-1', 'null', 'undefined', 'NaN', '[]', '%5Bobject%20Object%5D', '..%2f..'],
  ...['%00', '%0a', '%ff', '%', '%F0%9F%A4%96', "'--", "1'%20or%20'1'='1", 'x'.repeat(5_000)],
  ...[id.toUpperCase(), id.slice(1), `${id}0`, `%7B${id}%7D`, id.replaceAll('-', ''), `${id}%0a`],
  ...[`%20${id}`, `${id}%00`, id.replace(/^(.{14})4/, '$17')],
];
/** Neither a page nor a page size. */
const notNumbers = [
  ...['', '%20', '0', '-1', '-0', '%2B1', '+1', '1.0', '1.5', '1e1', '0x1', '01', '1,0', 'x', '1x'],
  ...['NaN', 'Infinity', 'null', 'true', '1%00', '%201', '1%0a', '%EF%BC%91', '%D9%A1', '[1]'],
  ...['100000', '4294967296', '9007199254740993', '1' + '0'.repeat(400), "1';drop%20table%20x"],
];

type Issue = [path: string[], problem?: 'unexpected-field' | undefined];
const refusal = (part: 'params' | 'query', issues: Issue[]) =>
  JSON.stringify({
    error: 'invalid-request',
    issues: issues.map(([path, problem = 'invalid']) => ({ part, path, problem })),
  });

function cases(): [path: string, body: string][] {
  const query = (path: string[], problem?: 'unexpected-field') =>
    refusal('query', [[path, problem]]);
  const wrongId = refusal('params', [[['id']]]);
  const [unknown, trace] = [query([], 'unexpected-field'), `/api/matches/${id}/trace`];
  return [
    // An empty ID in a path is another path.
    ...notIds.slice(1).flatMap((wrong): [string, string][] => [
      [`/api/matches/${wrong}`, wrongId],
      [`/api/matches/${wrong}/trace?bot=A`, wrongId],
      // The path is checked first.
      [`/api/matches/${wrong}/trace?bot=C`, wrongId],
    ]),
    ...notIds.flatMap((wrong): [string, string][] => [
      [`/api/matches?player=${wrong}`, query(['player'])],
      [`/api/matches?player=${id}&before=${wrong}`, query(['before'])],
    ]),
    ['/api/matches', query(['player'])],
    [`/api/matches?before=${id}`, query(['player'])],
    [`/api/matches?player=${id}&player=${id}`, query(['player'])],
    [`/api/matches?player=${id}&before=${id}&before=${id}`, query(['before'])],
    [`/api/matches?player=${id}&page=2`, unknown],
    [`/api/matches?player=${id}&__proto__=1`, unknown],
    [`/api/matches?Player=${id}`, refusal('query', [[['player']], [[], 'unexpected-field']])],
    [`/api/matches?player=x&before=y`, refusal('query', [[['player']], [['before']]])],

    ...['', 'a', 'C', 'AB', 'A%20', '%20A', 'A%00', '1', 'null', '%D0%90', 'x'.repeat(5_000)].map(
      (bot): [string, string] => [`${trace}?bot=${bot}`, query(['bot'])],
    ),
    [trace, query(['bot'])],
    [`${trace}?bot=A&bot=B`, query(['bot'])],
    [`${trace}?bot=A&bot=A`, query(['bot'])],
    [`${trace}?bot[]=A`, refusal('query', [[['bot']], [[], 'unexpected-field']])],
    [`${trace}?bot=A&player=${id}`, unknown],

    ...notNumbers.flatMap((wrong): [string, string][] => [
      [`/api/leaderboard?page=${wrong}`, query(['page'])],
      [`/api/leaderboard?pageSize=${wrong}`, query(['pageSize'])],
    ]),
    ['/api/leaderboard?pageSize=51', query(['pageSize'])],
    ['/api/leaderboard?page=1&page=2', query(['page'])],
    ['/api/leaderboard?pageSize=5&pageSize=5', query(['pageSize'])],
    ['/api/leaderboard?size=5', unknown],
    ['/api/leaderboard?page=0&pageSize=0', refusal('query', [[['page']], [['pageSize']]])],
  ];
}

signInTest('an address that can’t be right says what is wrong with it', async ({ world }) => {
  const player = await join(world, '1');
  const visitor = world.browser();
  for (const [path, body] of cases()) {
    const label = path.slice(0, 200);
    const answer = await all(await visitor.request(path));
    expect(answer.status, label).toBe(400);
    expect(answer.body, label).toBe(body);
    expect(answer.headers, label).toContainEqual(['cache-control', 'no-store']);
    expect(await all(await player.request(path)), label).toEqual(answer);
  }
  expect(world.logged()).toBe('');
});

signInTest('the largest values that are allowed work', async ({ world }) => {
  const visitor = world.browser();
  for (const [page, pageSize] of [
    [99_999, 50],
    [99_999, 1],
    [1, 50],
  ]) {
    const response = await visitor.request(`/api/leaderboard?page=${page}&pageSize=${pageSize}`);
    expect(await response.json()).toEqual({ page, pageSize, total: 0, entries: [] });
  }
  const response = await visitor.request(`/api/matches?player=${id}&before=${randomUUID()}`);
  expect(await response.json()).toEqual({ matches: [], more: false });
});
