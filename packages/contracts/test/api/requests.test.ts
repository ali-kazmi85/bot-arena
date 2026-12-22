import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { apiExamples, matchFixtures } from '../../fixtures/index.ts';
import {
  apiErrors,
  botNameSchema,
  builtInNameSchema,
  displayNameSchema,
  endpoints,
  idSchema,
  invalidRequest,
  leaderboardQuerySchema,
  MAX_BODY_BYTES,
  MAX_ISSUES,
  MAX_NODES,
  measureProgram,
  programSchema,
  requestFieldSchema,
  returnPathSchema,
  signInCallbackQuerySchema,
  submitRequestSchema,
} from '../../src/index.ts';
import type { Endpoint, EndpointName, Statement } from '../../src/index.ts';
import { loop, move, program, randomFrom, when } from '../helpers.ts';

const script = matchFixtures['full-match'].scripts.B;
const names = Object.keys(endpoints) as EndpointName[];
const accepts = (schema: z.ZodType, value: unknown) => schema.safeParse(value).success;
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

describe('a submission', () => {
  it('takes a name and an AST', () => {
    const { data } = submitRequestSchema.safeParse({ botName: 'Hunter', script });
    expect(data).toEqual({ botName: 'Hunter', script });
  });

  it.each([
    ...['result', 'results', 'winner', 'outcome', 'matches', 'series', 'points', 'log', 'trace'],
    ...['rating', 'ratingChange', 'rank', 'seed', 'seeds', 'opponent', 'number', 'active'],
    ...['id', 'player', 'playerId', 'text', 'source', 'é', '', 'constructor'],
  ])('refuses "%s", beside the script or in it', (field) => {
    const refusal = (value: unknown) => {
      const { error } = submitRequestSchema.safeParse(value);
      return error && invalidRequest('body', error).issues;
    };
    const unexpected = (...path: string[]) => [{ part: 'body', path, problem: 'unexpected-field' }];
    expect(refusal({ botName: 'Hunter', script, [field]: 1 })).toEqual(unexpected());
    expect(refusal({ botName: 'Hunter', script: { ...script, [field]: 1 } })).toEqual(
      unexpected('script'),
    );
  });

  it.each([
    ...[undefined, null, '', 'loop { move }', 1, true, [], {}, { body: [] }],
    ...[{ astVersion: 2, body: [] }, { astVersion: '1', body: [] }, JSON.stringify(script)],
  ])('refuses %j as a script', (value) => {
    expect(accepts(submitRequestSchema, { botName: 'Hunter', script: value })).toBe(false);
  });

  it.each([null, undefined, 1, 'x', [], [script], script])('refuses %j as a body', (value) => {
    expect(accepts(submitRequestSchema, value)).toBe(false);
  });
});

describe('the body limit', () => {
  /** The longest JSON for a script of 500 nodes, over many shapes of statement. */
  const statements: [string, () => Statement, number][] = [
    ['turns', () => ({ id: 0, type: 'turn', direction: 'right' }), 1],
    ['loops', () => loop([], null), 1],
    [
      'conditions',
      () => ({
        id: 0,
        type: 'if',
        branches: [{ condition: { id: 0, sensor: 'radar', value: 'behind' }, body: [] }],
        else: null,
      }),
      2,
    ],
  ];

  it.each(statements)('leaves room for twice the largest valid script of %s', (_, make, nodes) => {
    const body = Array.from({ length: MAX_NODES / nodes }, make);
    // Escaped as \ud83e\udd16, an emoji is the longest a character can get.
    const request = { botName: '🤖'.repeat(40), script: program(body) };
    expect(accepts(submitRequestSchema, request)).toBe(true);
    expect(bytes(request) + 40 * 8).toBeLessThan(MAX_BODY_BYTES / 2);
  });

  it('has a defined error on every endpoint that takes a body, and only there', () => {
    expect(apiErrors['body-too-large'].status).toBe(413);
    for (const endpoint of Object.values<Endpoint>(endpoints)) {
      expect(endpoint.errors.includes('body-too-large')).toBe(endpoint.body !== undefined);
    }
    const example = apiExamples.submitVersion.errors['body-too-large'];
    expect(accepts(apiErrors['body-too-large'].body, example)).toBe(true);
  });

  it('has another error for a script that fits but has too many nodes or levels', () => {
    let nested = [move()];
    for (let level = 0; level < 11; level += 1) nested = [loop(nested)];
    for (const body of [Array.from({ length: 501 }, move), nested]) {
      const large = program(body);
      expect(bytes(large)).toBeLessThan(MAX_BODY_BYTES);
      expect(accepts(submitRequestSchema, { botName: 'Hunter', script: large })).toBe(false);
      const error = { error: 'script-over-limit', ...measureProgram(large) };
      expect(accepts(apiErrors['script-over-limit'].body, error)).toBe(true);
    }
  });
});

describe('text fields', () => {
  it.each<[string, z.ZodType, unknown[], unknown[]]>([
    [
      'a display name',
      displayNameSchema,
      [
        'abc',
        'a'.repeat(20),
        'a12',
        '12a',
        '_a_',
        '-_x',
        '1234567890123456789z',
        'oni_circuit',
        ...builtInNameSchema.options,
      ],
      [
        ...['123', '1076915035', '10769150350006150715', '1-2', '___', '-_-', '1'.repeat(300_000)],
        ...['', 'ab', 'a'.repeat(21), ' abc', 'abc ', 'a b c', 'abc\n', 'a.b.c', 'a@b.c', 'ünï'],
        ...['аbс', 'ａｂｃ', 'ab\u200bc', 'abc\0', '🤖🤖🤖', 123, null, undefined, ['abc'], {}],
      ],
    ],
    [
      'a bot name',
      botNameSchema,
      [
        ...['H', 'Hunter copy', ' x ', 'é', 'ボット', '🤖', '👩‍🚀', "Bobby'); --", '<b>x</b>'],
        ...['x'.repeat(40), '🤖'.repeat(40)],
      ],
      [
        ...['', ' ', '\u00a0', '\u3000', '\u200b', 'x'.repeat(41), '🤖'.repeat(41), ' '.repeat(40)],
        ...[
          'a\nb',
          'a\r',
          'a\tb',
          'a\0',
          '\u2028a',
          '\ud83e',
          'a\u007f',
          1,
          null,
          undefined,
          ['x'],
        ],
      ],
    ],
    [
      'an ID',
      idSchema,
      ['0b7e1f0c-93a4-4c1d-8f2e-5a6b7c8d9e0f'],
      [
        ...[
          '',
          '1',
          '0B7E1F0C-93A4-4C1D-8F2E-5A6B7C8D9E0F',
          '00000000-0000-0000-0000-000000000000',
        ],
        ...['0b7e1f0c-93a4-1c1d-8f2e-5a6b7c8d9e0f', '0b7e1f0c-93a4-4c1d-7f2e-5a6b7c8d9e0f'],
        ...['0b7e1f0c93a44c1d8f2e5a6b7c8d9e0f', ' 0b7e1f0c-93a4-4c1d-8f2e-5a6b7c8d9e0f'],
        ...['0b7e1f0c-93a4-4c1d-8f2e-5a6b7c8d9e0f\n', "' or 1=1 --", '../me', 1, null, []],
      ],
    ],
  ])('%s', (_, schema, right, wrong) => {
    expect(right.filter((value) => !accepts(schema, value))).toEqual([]);
    expect(wrong.filter((value) => accepts(schema, value))).toEqual([]);
  });
});

describe('a return address', () => {
  it.each([
    '/',
    '/leaderboard',
    '/workshop/submit?from=text&turn=3',
    '/a/b/',
    '/?x',
    '/matches/a-1',
  ])('accepts %s', (path) => {
    expect(accepts(returnPathSchema, path)).toBe(true);
  });

  it.each([
    ...['', 'leaderboard', '//evil.example', '/\\evil.example', '\\\\evil.example', '///evil'],
    ...['https://evil.example', 'javascript:alert(1)', '/\t/evil.example', '/\n/evil', ' /', '/ '],
    ...['/%2f/evil', '/..//evil', '/.//evil', '/a//evil', '/a?x=//evil', '/a#//evil', '/a\r\nX: 1'],
    ...['/@evil.example', '/é', `/${'a'.repeat(200)}`, '/a\n', null, 1, ['/']],
  ])('refuses %j', (path) => {
    expect(accepts(returnPathSchema, path)).toBe(false);
  });

  it('never leaves the site, whatever is accepted', () => {
    const random = randomFrom(7);
    const pieces = ['/', '//', '\\', 'a', 'evil.example', '.', '..', '?', '&', '=', '#', '@', ':'];
    pieces.push('%2f', '\t', '\n', ' ', 'https:', '_', '-', '9', 'é');
    let accepted = 0;
    for (let i = 0; i < 50_000; i += 1) {
      const length = 1 + random(6);
      const path = '/' + Array.from({ length }, () => pieces[random(pieces.length)]).join('');
      if (!accepts(returnPathSchema, path)) continue;
      accepted += 1;
      const url = new URL(path, 'https://arena.example');
      expect(url.origin + url.pathname + url.search).toBe(
        `https://arena.example${path}`.replace(/\?$/, ''),
      );
    }
    expect(accepted).toBeGreaterThan(500);
  });
});

it('ignores what else Google adds to its callback, and limits what we read', () => {
  const extra = {
    iss: 'https://accounts.google.com',
    scope: 'openid',
    authuser: '0',
    prompt: 'none',
  };
  expect(signInCallbackQuerySchema.parse({ state: 's', code: 'c', ...extra })).toEqual({
    state: 's',
    code: 'c',
  });
  expect(accepts(signInCallbackQuerySchema, { error: 'access_denied', state: 's' })).toBe(true);
  for (const field of ['state', 'code', 'error']) {
    expect(accepts(signInCallbackQuerySchema, { [field]: 'x'.repeat(2048) })).toBe(true);
    for (const wrong of ['x'.repeat(2049), 1, null, ['x']]) {
      expect(accepts(signInCallbackQuerySchema, { [field]: wrong })).toBe(false);
    }
  }
});

describe('leaderboard pages', () => {
  it('are numbers, and optional', () => {
    expect(leaderboardQuerySchema.parse({})).toEqual({});
    expect(leaderboardQuerySchema.parse({ page: '99999', pageSize: '50' })).toEqual({
      page: 99_999,
      pageSize: 50,
    });
  });

  it.each([
    ...['', '0', '-1', '+1', '01', '1.5', '1e3', ' 1', '1 ', '1\n', '0x1', 'x', '١', 'NaN'],
    ...['100000', '9'.repeat(400), 1, null, ['1'], true],
  ])('refuse %j', (value) => {
    expect(accepts(leaderboardQuerySchema, { page: value })).toBe(false);
    expect(accepts(leaderboardQuerySchema, { pageSize: value })).toBe(false);
  });

  it('have at most 50 players', () => {
    expect(accepts(leaderboardQuerySchema, { pageSize: '51' })).toBe(false);
  });
});

describe('an invalid request', () => {
  const requests = names.flatMap((name) =>
    (['params', 'query', 'body'] as const).flatMap((part) => {
      const schema = (endpoints[name] as Endpoint)[part];
      return schema && name !== 'signInCallback'
        ? [[`${name} ${part}`, part, schema, apiExamples[name].request[part]] as const]
        : [];
    }),
  );
  const wrongValues: unknown[] = [
    ...[null, true, -1, 1.5, 1e21, '', ' ', 'x', 'é', '\0', 'player@example.com'],
    ...['x'.repeat(10_000), [], [null], {}, { x: 1 }, { __proto__: null, constructor: 1 }],
  ];

  /** The error for a request, checked against its schema. `undefined` if the request is valid. */
  function refusal(part: 'params' | 'query' | 'body', schema: z.ZodType, value: unknown) {
    const { error } = schema.safeParse(value);
    if (!error) return undefined;
    const response = invalidRequest(part, error);
    expect(apiErrors['invalid-request'].body.safeParse(response).error).toBeUndefined();
    expect(bytes(response)).toBeLessThan(10_000);
    return response;
  }

  it('can name every field a request has', () => {
    const fields = new Set<string>();
    const visit = (node: unknown): void => {
      if (typeof node !== 'object' || node === null) return;
      const { properties } = node as { properties?: object };
      for (const field of Object.keys(properties ?? {})) fields.add(field);
      Object.values(node).forEach(visit);
    };
    for (const [, , schema] of requests) visit(z.toJSONSchema(schema, { io: 'input' }));
    visit(z.toJSONSchema(programSchema));
    expect([...fields].sort()).toEqual([...requestFieldSchema.options].sort());
  });

  it.each(requests)(
    '%s: every wrong or missing field gives a valid error',
    (_, part, schema, example) => {
      const document = { root: structuredClone(example) };
      let refused = 0;
      const visit = (container: Record<string, unknown>) => {
        for (const [key, original] of Object.entries(container)) {
          for (const wrong of wrongValues) {
            container[key] = wrong;
            if (refusal(part, schema, document.root)) refused += 1;
          }
          Reflect.deleteProperty(container, key);
          refusal(part, schema, document.root);
          container[key] = original;
          if (typeof original === 'object' && original !== null) {
            visit(original as Record<string, unknown>);
          }
        }
      };
      visit(document);
      expect(refused).toBeGreaterThan(wrongValues.length);
    },
  );

  it('can point at the deepest place in a script', () => {
    let body: Statement[] = [{ id: 0, type: 'turn', direction: 'around' as 'left' }];
    for (let level = 0; level < 10; level += 1) body = [when(body)];
    const value = { botName: 'Deep', script: program(body) };
    const [issue] = refusal('body', submitRequestSchema, value)?.issues ?? [];
    expect(issue?.path).toHaveLength(44);
    expect(issue?.path.slice(-2)).toEqual([0, 'direction']);
  });

  it('gives the first problems only, and nothing that was sent', () => {
    const body = Array.from({ length: 400 }, () => ({ type: 'player@example.com' }));
    const value = { botName: 'Hunter', script: { astVersion: 1, body } };
    const response = refusal('body', submitRequestSchema, value);
    expect(response?.issues).toHaveLength(MAX_ISSUES);
    expect(JSON.stringify(response)).not.toContain('example.com');
  });
});
