import { once } from 'node:events';
import { request } from 'node:http';
import type { IncomingHttpHeaders, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { gzipSync } from 'node:zlib';
import {
  apiErrors,
  MAX_BODY_BYTES,
  MAX_LEVELS,
  MAX_NODES,
  measureProgram,
  submitRequestSchema,
} from '@bot-arena/contracts';
import type { ApiErrorCode } from '@bot-arena/contracts';
import { createAdaptorServer } from '@hono/node-server';
import { sql } from 'drizzle-orm';
import { expect } from 'vitest';
import { pick, randomFrom, randomProgram, times } from '../../../packages/script/test/helpers.ts';
import type { Random } from '../../../packages/script/test/helpers.ts';
import { createApp } from '../src/app.ts';
import type { Database } from '../src/database/client.ts';
import { SITE, signInTest as it } from './signInTest.ts';
import type { Browser } from './signInTest.ts';
import { finishRuns, join, script, send, stored, submission, submit } from './versionsTest.ts';

/** In every value that a test makes up, to look for in answers and in the log. */
const MARK = 'pr1vate';
const valid = JSON.stringify(submission);
const JSON_TYPE = 'application/json';

const nested = (open: string, close: string, count: number, inside = '') =>
  open.repeat(count) + inside + close.repeat(count);
/** A valid submission but for these fields of the script. */
const withBody = (body: string) =>
  `{"botName":"${MARK}","script":{"astVersion":1,"body":[${body}]}}`;
/** With this many levels, each inside the one before it. */
const levels = (count: number) =>
  withBody(nested('{"id":1,"type":"loop","count":null,"body":[', ']}', count));
const statement = (fields: string) => withBody(`{"id":1,${fields}}`);

/** Expects this error, in the contract's form, with nothing of what was sent. */
async function expectError(response: Response, code: ApiErrorCode, what: string) {
  const text = await response.text();
  expect(`${response.status} ${text}`, what.slice(0, 200)).toMatch(
    `${apiErrors[code].status} {"error":"${code}"`,
  );
  apiErrors[code].body.parse(JSON.parse(text));
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(text).not.toContain(MARK);
  expect(text.length).toBeLessThan(5_000);
  return JSON.parse(text) as unknown;
}

/** Nothing was stored or logged, and the day's ten submissions are still there. */
async function expectNoTrace(db: Pick<Database['db'], 'execute'>, browser: Browser, log: string) {
  expect(await stored(db)).toEqual([]);
  expect(log).toBe('');
  for (const number of times(10, (index) => index + 1)) {
    const response = await submit(browser);
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ number });
    await finishRuns(db);
  }
}

const cases: [string, ApiErrorCode, string | Uint8Array<ArrayBuffer>][] = [
  ['nothing', 'invalid-json', ''],
  ['blanks', 'invalid-json', ' \r\n\t'],
  ['half a body', 'invalid-json', valid.slice(0, -1)],
  ['two bodies', 'invalid-json', valid + valid],
  ['a form', 'invalid-json', `botName=${MARK}`],
  ['a comment', 'invalid-json', `${valid} // ${MARK}`],
  ['NaN', 'invalid-json', withBody('NaN')],
  ['a raw line break in a name', 'invalid-json', `{"botName":"${MARK}\n"}`],
  [
    'bytes that aren’t UTF-8',
    'invalid-json',
    Buffer.from(valid.replace('first', '\xff'), 'latin1'),
  ],
  ['half a character', 'invalid-json', Buffer.from(valid.replace('first', 'é')).subarray(0, 18)],
  ['UTF-16', 'invalid-json', Buffer.from(valid, 'utf16le')],
  ['a compressed body', 'invalid-json', gzipSync(valid)],
  ['lists that never close', 'invalid-json', '['.repeat(MAX_BODY_BYTES)],
  ['one byte too many', 'body-too-large', valid.padEnd(MAX_BODY_BYTES + 1)],
  ['too many bytes in fewer characters', 'body-too-large', 'é'.repeat(MAX_BODY_BYTES / 2 + 1)],
  ['null', 'invalid-request', 'null'],
  ['a number', 'invalid-request', '1e999'],
  ['a text', 'invalid-request', `"${MARK}"`],
  ['a list', 'invalid-request', `[${valid}]`],
  ['nothing in it', 'invalid-request', '{}'],
  ['deep lists', 'invalid-request', nested('[', ']', MAX_BODY_BYTES / 2)],
  ['deep objects', 'invalid-request', nested('{"a":', '}', 10_000, '1')],
  ['a deep name', 'invalid-request', `{"botName":${nested('[', ']', 30_000)},"script":null}`],
  ['a deep script', 'invalid-request', `{"botName":"a","script":${nested('[', ']', 30_000)}}`],
  [
    'a deep condition',
    'invalid-request',
    statement(
      `"type":"if","else":null,"branches":[{"condition":${nested('{"id":', '}', 9_000, '1')},"body":[]}]`,
    ),
  ],
  [
    'a huge list of branches’ fields',
    'invalid-request',
    withBody(times(400, () => `{"${MARK}${'k'.repeat(120)}":1}`).join()),
  ],
  ['thousands of fields', 'invalid-request', `{${times(5_000, (n) => `"k${n}":0`).join()}}`],
  ['a long name', 'invalid-request', `{"botName":"${' '.repeat(60_000)}","script":null}`],
  ['too many levels', 'script-over-limit', levels(MAX_LEVELS + 1)],
  ['far too many levels', 'script-over-limit', levels(1_400)],
  ['far too many commands', 'script-over-limit', withBody(times(20_000, () => '{}').join())],
  ['commands that are no objects', 'script-over-limit', withBody(times(30_000, () => '1').join())],
];

it.for(cases)('refuses %s', async ([, code, body], { world, database: { db } }) => {
  const browser = await join(world, '1');
  const before = process.cpuUsage();
  const response = await send(browser, body);
  // Milliseconds, really. This only notices one that takes far too long. It's the processor's time,
  // because on a busy machine a request also waits for its turn.
  const { user, system } = process.cpuUsage(before);
  expect((user + system) / 1_000).toBeLessThan(1_000);
  await expectError(response, code, String(body));
  await expectNoTrace(db, browser, world.logged());
});

it('refuses what the contract has no field or value for', async ({ world, database: { db } }) => {
  const browser = await join(world, '1');
  const at = (path: (string | number)[], problem = 'unexpected-field') => ({
    error: 'invalid-request',
    issues: [{ part: 'body', path, problem }],
  });
  // Results, ratings and seeds, at every level of a submission.
  const fields = ['result', 'results', 'winner', 'rating', 'ratingAfter', 'seed', 'seeds'].concat(
    ['matches', 'series', 'ranking', 'rank', 'status', 'number', 'active', 'id', 'playerId'],
    ['__proto__', 'constructor', 'prototype', 'toString', 'hasOwnProperty', 'é', '', MARK],
  );
  const action = '{"id":1,"type":"move"}';
  const condition = '{"id":2,"sensor":"scan","value":"wall"}';
  const branch = `{"condition":${condition},"body":[]}`;
  for (const field of fields) {
    const extra = `"${field}":{"${MARK}":1},`;
    const add = (json: string) => json.replace('{', `{${extra}`);
    const choice = `"type":"if","else":null,"branches":[${branch}]`;
    for (const [path, body] of [
      [[], add(valid)],
      [['script'], valid.replace('"script":{', `"script":{${extra}`)],
      ...(field === 'id'
        ? []
        : ([
            [['script', 'body', 0], withBody(add(action))],
            [['script', 'body', 0], withBody(add(`{"id":1,${choice}}`))],
            [
              ['script', 'body', 0, 'branches', 0, 'condition'],
              statement(choice.replace(condition, add(condition))),
            ],
          ] as const)),
      [['script', 'body', 0, 'branches', 0], statement(choice.replace(branch, add(branch)))],
    ] as const) {
      const response = await send(browser, body);
      expect(await expectError(response, 'invalid-request', body)).toEqual(at([...path]));
    }
  }

  for (const name of [
    '""',
    '"  "',
    '"\\u0000"',
    `"a\\u0000${MARK}"`,
    '"\\ud800"',
    '"a\\nb"',
  ].concat([
    `"${'x'.repeat(41)}"`,
    '"\\u2028"',
    '"\\u200b"',
    'null',
    '1',
    '[]',
    '{}',
    `["${MARK}"]`,
  ])) {
    const response = await send(browser, `{"botName":${name},"script":${JSON.stringify(script)}}`);
    expect(await expectError(response, 'invalid-request', name)).toEqual(
      at(['botName'], 'invalid'),
    );
  }
  for (const id of ['1e999', '-1e999', '0', '2', '-1', '1.5', '"1"', 'null', '1e-400', '501']) {
    const response = await send(browser, withBody(action.replace('1', id)));
    const { issues } = apiErrors['invalid-request'].body.parse(
      await expectError(response, 'invalid-request', id),
    );
    // Some values are wrong in more than one way.
    expect(issues[0]).toEqual({
      part: 'body',
      path: ['script', 'body', 0, 'id'],
      problem: 'invalid',
    });
  }
  for (const count of ['0', '100', '1e999', '1.5', '-0', '"3"', 'false', '"\\ud800"']) {
    const response = await send(browser, statement(`"type":"loop","body":[],"count":${count}`));
    const { issues } = apiErrors['invalid-request'].body.parse(
      await expectError(response, 'invalid-request', count),
    );
    // Some values are wrong in more than one way.
    expect(issues[0]).toEqual({
      part: 'body',
      path: ['script', 'body', 0, 'count'],
      problem: 'invalid',
    });
  }
  await expectNoTrace(db, browser, world.logged());
});

/** Everything in a value that can be replaced or removed, as the object it's in and its key. */
function placesIn(value: unknown): [Record<string, unknown>, string][] {
  if (typeof value !== 'object' || value === null) return [];
  const parent = value as Record<string, unknown>;
  return Object.keys(parent).flatMap((key) => [[parent, key], ...placesIn(parent[key])]);
}

const junk = [
  ...[null, true, 0, -1, 1.5, 1e308, '', ' ', MARK, 'move', 'if', 'loop', 'é🤖', '\0', '\ud800'],
  ...[
    [],
    {},
    [[]],
    [null],
    { type: 'if' },
    { type: 'loop', body: [{}] },
    { __proto__: null, id: 1 },
  ],
];

/** Changes a valid submission in up to three places, so that it's probably not valid any more. */
function damage(random: Random): string {
  const body: unknown = {
    botName: `${MARK} ${random(100)}`,
    script: randomProgram(random, random(5) + 1, 4),
  };
  for (let left = random(4); left > 0; left -= 1) {
    const [parent, key] = pick(random, placesIn(body));
    const kind = random(5);
    if (kind === 0) parent[key] = structuredClone(pick(random, junk));
    if (kind === 1 && Array.isArray(parent)) parent.splice(Number(key), 1);
    else if (kind === 1) Reflect.deleteProperty(parent, key);
    if (kind === 2) parent[`${key}${random(2) === 0 ? MARK : 's'}`] = 1;
    if (kind === 3) parent[key] = [structuredClone(parent[key])];
    if (kind === 4 && Array.isArray(parent)) parent.push(structuredClone(parent[key]));
  }
  const text = JSON.stringify(body);
  const position = random(text.length);
  // Now and then, one character is lost.
  return random(8) === 0 ? text.slice(0, position) + text.slice(position + 1) : text;
}

/** What the contract says about a body: the error, or nothing. */
function expected(text: string): ApiErrorCode | undefined {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return 'invalid-json';
  }
  const size = measureProgram((body as { script?: unknown } | null)?.script);
  if (size.nodes > MAX_NODES || size.levels > MAX_LEVELS) return 'script-over-limit';
  return submitRequestSchema.safeParse(body).success ? undefined : 'invalid-request';
}

it('agrees with the contract on 1,500 generated bodies', async ({ world, database: { db } }) => {
  const browser = await join(world, '1');
  const random = randomFrom(28);
  await submit(browser);
  const before = await stored(db);
  const found = new Map<string, number>();
  for (const body of times(1_500, () => damage(random))) {
    // A version is being ranked, so this is what a valid one gets.
    const code = expected(body) ?? 'ranking-in-progress';
    found.set(code, (found.get(code) ?? 0) + 1);
    await expectError(await send(browser, body), code, body);
  }
  expect(await stored(db)).toEqual(before);
  expect(world.logged()).toBe('');
  expect(found.get('invalid-request')).toBeGreaterThan(500);
  expect(found.get('invalid-json')).toBeGreaterThan(50);
  expect(found.get('ranking-in-progress')).toBeGreaterThan(200);
}, 60_000);

it('gives the first of several errors', async ({ world, database: { db } }) => {
  const tooLarge = ' '.repeat(MAX_BODY_BYTES + 1);
  const tooDeep = levels(MAX_LEVELS + 1);
  const visitor = world.browser();
  const newcomer = world.browser();
  await newcomer.signIn('1');
  const from = (browser: Browser, site: string, body: string, type = JSON_TYPE) =>
    browser.request('/api/versions', {
      method: 'POST',
      body,
      headers: { 'content-type': type, 'sec-fetch-site': site },
    });

  await expectError(await from(visitor, 'cross-site', tooLarge), 'cross-site', '');
  await expectError(await from(visitor, 'same-origin', tooLarge), 'signed-out', '');
  const here = (body: string, type?: string) => from(newcomer, 'same-origin', body, type);
  await expectError(await here(tooLarge, 'text/plain'), 'body-too-large', '');
  await expectError(await here(tooDeep, 'text/plain'), 'invalid-json', '');
  await expectError(await here(valid, ''), 'invalid-json', '');
  const unknown = tooDeep.replace('{', '{"rating":1,');
  expect(await expectError(await here(unknown), 'script-over-limit', '')).toEqual({
    error: 'script-over-limit',
    nodes: MAX_LEVELS + 1,
    levels: MAX_LEVELS + 1,
  });
  await expectError(await here('{}'), 'invalid-request', '');
  await expectError(await here(valid), 'name-required', '');
  expect(await stored(db)).toEqual([]);
});

it('counts the bytes that arrive, however they are sent', async ({ world, database: { db } }) => {
  const browser = await join(world, '1');
  const { fetch } = createApp({ ...world.options, signIn: world.options.signIn });
  const server = createAdaptorServer({ fetch }) as Server;
  await once(server.listen(0, '127.0.0.1'), 'listening');
  const { port } = server.address() as AddressInfo;
  const cookie = [...browser.cookies].map((pair) => pair.join('=')).join('; ');

  /** Sends pieces of a body until the server has answered. */
  const stream = (headers: IncomingHttpHeaders, pieces: string[]) =>
    new Promise<string>((done, fail) => {
      const sending = request({
        ...{ host: '127.0.0.1', port, path: '/api/versions', method: 'POST', agent: false },
        headers: { cookie, 'content-type': JSON_TYPE, host: new URL(SITE).host, ...headers },
      });
      sending.on('response', (response) => {
        let text = `${response.statusCode} `;
        response.on('data', (data: Buffer) => (text += data.toString()));
        response.on('end', () => {
          done(text);
          sending.destroy();
        });
      });
      // The server may close the connection of a body that it doesn't want to the end.
      sending.on('error', fail);
      for (const piece of pieces) sending.write(piece);
      sending.end();
    });

  try {
    const chunked = { 'transfer-encoding': 'chunked' };
    const tooLarge = '413 {"error":"body-too-large"}';
    const notJson = '400 {"error":"invalid-json"}';
    expect(
      await stream(
        chunked,
        times(80, () => ' '.repeat(1024)),
      ),
    ).toBe(tooLarge);
    expect(await stream({ 'content-length': '70000' }, [' '.repeat(70_000)])).toBe(tooLarge);
    // What it says it is counts, and the rest is never read.
    expect(await stream({ 'content-length': '10' }, [valid.slice(0, 10)])).toBe(notJson);
    const zipped = { ...chunked, 'content-encoding': 'gzip' };
    expect(await stream(zipped, [gzipSync(valid).toString('latin1')])).toBe(notJson);
    expect(await stored(db)).toEqual([]);
    expect(await stream(chunked, Array.from(valid))).toMatch(/^201 /);
  } finally {
    server.closeAllConnections();
    await once(server.close(), 'close');
  }
  expect(world.logged()).toBe('');
});

it('stops a player who keeps trying, but nobody else', async ({ world, database: { db } }) => {
  const [first, second] = [await join(world, '1'), await join(world, '2')];
  world.now.setTime(world.now.getTime() + 1);
  const app = createApp(world.options);
  const post = (browser: Browser, body: string) =>
    app.request(`${SITE}/api/versions`, {
      method: 'POST',
      body,
      headers: {
        'content-type': JSON_TYPE,
        cookie: [...browser.cookies].map((pair) => pair.join('=')).join('; '),
      },
    });
  for (let tries = 0; tries < 30; tries += 1)
    await expectError(await post(first, '{'), 'invalid-json', '');

  world.now.setTime(world.now.getTime() + 20_500);
  // Before the body is looked at.
  const response = await post(first, ' '.repeat(MAX_BODY_BYTES + 1));
  expect(response.headers.get('retry-after')).toBe('40');
  await expectError(response, 'rate-limited', '');
  await expectError(await post(first, valid), 'rate-limited', '');
  expect((await post(second, valid)).status).toBe(201);
  expect(await stored(db)).toHaveLength(1);

  world.now.setTime(world.now.getTime() + 39_500);
  expect((await post(first, valid)).status).toBe(201);
});

it('stores what the contract allows at its very limits', async ({ world, database: { db } }) => {
  const browser = await join(world, '1');
  const program = (body: unknown[]) => ({ astVersion: 1, body });
  const deepest = times(MAX_LEVELS, (index) => index + 1).reduceRight<unknown[]>(
    (body, id) => [{ id, type: 'loop', count: 99, body }],
    [],
  );
  const bodies = [
    { botName: '🤖'.repeat(40), script: program(deepest) },
    { botName: 'x', script: program(times(MAX_NODES, (n) => ({ id: n + 1, type: 'shoot' }))) },
  ];
  for (const body of bodies) {
    const padded = JSON.stringify(body).padEnd(MAX_BODY_BYTES - 2 * 40);
    const response = await send(browser, padded, 'Application/JSON; charset=utf-8');
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject(body);
    await finishRuns(db);
  }
  const { rows } = await db.execute<{ names: number }>(
    sql`select char_length(bot_name) as names from versions order by number`,
  );
  expect(rows.map(({ names }) => names)).toEqual([40, 1]);
});
