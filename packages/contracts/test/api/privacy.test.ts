import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { apiExamples, matchFixtures } from '../../fixtures/index.ts';
import {
  apiErrors,
  builtInTraceSchema,
  endpoints,
  eventLogSchema,
  matchTraceSchema,
} from '../../src/index.ts';
import type { Endpoint, EndpointName } from '../../src/index.ts';

// Checks the schemas, not only the examples: a schema that passes has no place for a secret.

type Json = Record<string, unknown>;

/** Everything that anyone can be sent. Any error counts, because a visitor can call anything. */
const publicSchemas: [string, z.ZodType][] = [
  ...Object.entries<Endpoint>(endpoints)
    .filter(([, { access }]) => access === 'public')
    .map(([name, { response }]): [string, z.ZodType] => [name, response.body]),
  ...Object.entries(apiErrors).map(([code, { body }]): [string, z.ZodType] => [code, body]),
];

/** What a public response can say. Adding to these lists makes something public. */
const publicFields = [
  ...['id', 'name', 'builtIn', 'playedAt', 'players', 'A', 'B', 'log'],
  ...['matches', 'more', 'bot', 'opponent', 'outcome', 'reason', 'turns'],
  ...['page', 'pageSize', 'total', 'entries', 'rank', 'player', 'rating'],
  ...['seriesPlayed', 'winRate', 'record', 'win', 'draw', 'loss', 'latestMatchId'],
  ...['error', 'issues', 'part', 'path', 'problem', 'nodes', 'levels', 'versionId', 'resetsAt'],
];
const id = '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$';
const displayName = '^(?=[0-9_-]*[A-Za-z])[A-Za-z0-9_-]{3,20}$';

interface Found {
  fields: Set<string>;
  words: Set<string>;
  patterns: Set<string>;
  /** Anything that could hold unlisted data. */
  open: string[];
}

/** Lists what a schema can hold, and refuses every kind of node it doesn't know. */
function inspect(schema: z.ZodType): Found {
  const root = z.toJSONSchema(schema) as Json;
  const found: Found = { fields: new Set(), words: new Set(), patterns: new Set(), open: [] };
  const seen = new Set<unknown>();
  const visit = (node: Json, path: string): void => {
    if (seen.has(node)) return;
    seen.add(node);
    const text = (value: unknown) => {
      if (typeof value === 'string') found.words.add(value);
    };
    if (typeof node.$ref === 'string') {
      const target = node.$ref.split('/').slice(1);
      visit(
        target.reduce((at, key) => at[key] as Json, root),
        path,
      );
    } else if ('const' in node) {
      text(node.const);
    } else if (Array.isArray(node.enum)) {
      node.enum.forEach(text);
    } else if (Array.isArray(node.anyOf ?? node.oneOf)) {
      for (const option of (node.anyOf ?? node.oneOf) as Json[]) visit(option, path);
    } else if (node.type === 'object') {
      if (node.additionalProperties !== false) found.open.push(path);
      for (const [key, value] of Object.entries((node.properties ?? {}) as Json)) {
        found.fields.add(key);
        visit(value as Json, `${path}.${key}`);
      }
    } else if (node.type === 'array') {
      const tuple = node.prefixItems as Json[] | undefined;
      if (!tuple && typeof node.maxItems !== 'number') found.open.push(path);
      for (const item of tuple ?? [node.items as Json]) visit(item, `${path}[]`);
    } else if (node.type === 'string' && typeof node.pattern === 'string') {
      found.patterns.add(node.pattern);
    } else if (!['integer', 'number', 'boolean', 'null'].includes(node.type as string)) {
      found.open.push(path);
    }
  };
  visit(root, '');
  return found;
}

const merge = (key: 'fields' | 'words' | 'patterns', schemas: z.ZodType[]) =>
  new Set(schemas.flatMap((schema) => [...inspect(schema)[key]]));

const { scripts, traces } = matchFixtures['full-match'];
const secrets: [string, unknown][] = [
  ['an email address', 'player@example.com'],
  ['an encoded email address', 'player%40example.com'],
  // Google sets a maximum of 255 characters and no minimum.
  ['a Google ID', '110169484474386276334'],
  ['a 20-digit Google ID', '10769150350006150715'],
  ['a 10-digit Google ID', '1076915035'],
  ['a 3-digit Google ID', '107'],
  ['a script as text', 'loop { move }'],
  ['a script as JSON', JSON.stringify(scripts.A)],
  ['a script', scripts.A],
  ["a script's statements", scripts.A.body],
  ['a trace', traces.A],
  ["a trace's turns", traces.A.turns],
  ['a trace as JSON', JSON.stringify(traces.A)],
];

describe.each(publicSchemas)('%s', (_, schema) => {
  const found = inspect(schema);

  it('is closed: every object is strict, and every list and string is limited', () => {
    expect(found.open).toEqual([]);
  });

  it('has only fields that are listed as public', () => {
    const allowed = new Set([...publicFields, ...inspect(eventLogSchema).fields]);
    expect([...found.fields].filter((field) => !allowed.has(field))).toEqual([]);
  });
});

it('gives public responses no text but IDs, times, display names and the event log', () => {
  const patterns = merge(
    'patterns',
    publicSchemas.map(([, schema]) => schema),
  );
  const [time] = inspect(apiErrors['daily-limit'].body).patterns;
  const inLog = inspect(eventLogSchema).patterns;
  expect(patterns).toEqual(new Set([id, displayName, time, ...inLog]));
  for (const pattern of patterns) {
    for (const [what, secret] of secrets) {
      if (typeof secret !== 'string') continue;
      expect([pattern, what, new RegExp(pattern, 'u').test(secret)]).toEqual([
        pattern,
        what,
        false,
      ]);
    }
  }
});

/** A long list's first and last items stand for the rest, such as the turns of a log. */
const sampleKeys = (value: object) => {
  const keys = Object.keys(value);
  return keys.length > 20 ? [...keys.slice(0, 1), ...keys.slice(-1)] : keys;
};

/** Every object and list inside a value. */
function* containers(value: unknown): Generator<Json> {
  if (typeof value !== 'object' || value === null) return;
  yield value as Json;
  for (const key of sampleKeys(value)) yield* containers((value as Json)[key]);
}

describe('a secret put anywhere in a public example is refused', () => {
  const examples = (Object.keys(endpoints) as EndpointName[]).flatMap((name) => {
    const endpoint: Endpoint = endpoints[name];
    const { success, errors } = apiExamples[name];
    return [
      ...(endpoint.access === 'public'
        ? success.map((body) => [name, endpoint.response.body, body] as const)
        : []),
      ...Object.entries(errors).map(
        ([code, body]) =>
          [`${name} ${code}`, apiErrors[code as keyof typeof apiErrors].body, body] as const,
      ),
    ];
  });

  it.each(examples)('%s', (_, schema, example) => {
    const accepted: string[] = [];
    const root = { body: structuredClone(example) as unknown };
    for (const part of [root, ...containers(root.body)] as Json[]) {
      const slots = part === root || Array.isArray(part) ? [] : ['extra', 'script', 'trace'];
      for (const key of [...sampleKeys(part), ...slots]) {
        const had = Object.hasOwn(part, key);
        const original = part[key];
        for (const [what, secret] of secrets) {
          part[key] = secret;
          if (schema.safeParse(root.body).success) accepted.push(`${key} = ${what}`);
        }
        if (had) part[key] = original;
        else Reflect.deleteProperty(part, key);
      }
    }
    expect(accepted).toEqual([]);
  });
});

describe('scripts, traces and bot names', () => {
  const holders = (field: string) =>
    Object.entries<Endpoint>(endpoints)
      .filter(([, { response }]) => {
        if (response.body instanceof z.ZodNull) return false;
        return inspect(response.body).fields.has(field);
      })
      .map(([name]) => name);

  it('are only in responses for their owner', () => {
    expect(holders('script')).toEqual(['submitVersion', 'getVersion', 'retryRanking', 'getTrace']);
    expect(holders('trace')).toEqual(['getTrace']);
    expect(holders('botName')).toEqual([
      'getMe',
      'setName',
      'submitVersion',
      'getVersion',
      'retryRanking',
      'getTrace',
    ]);
  });

  it('are public only for the built-in bots', () => {
    const open = Object.entries<Endpoint>(endpoints)
      .filter(([, { access }]) => access === 'owner-or-built-in')
      .map(([name]) => name);
    expect(open).toEqual(['getTrace']);

    const [own, builtIn] = apiExamples.getTrace.success;
    expect(builtInTraceSchema.safeParse(builtIn).success).toBe(true);
    for (const wrong of [
      own,
      { ...own, builtIn: true },
      { ...builtIn, builtIn: false },
      { ...builtIn, name: 'nightshift' },
      { ...builtIn, name: 'hunter' },
      { ...builtIn, botName: 'Hunter' },
      { ...builtIn, versionId: apiExamples.getVersion.success[0]?.id },
    ]) {
      expect(builtInTraceSchema.safeParse(wrong).success).toBe(false);
    }
    expect(matchTraceSchema.options).toContain(builtInTraceSchema);
  });
});

it("gives nobody an email address or a Google ID, not even the player's own", () => {
  for (const [name, { response }] of Object.entries<Endpoint>(endpoints)) {
    const fields = [...inspect(response.body).fields].join(' ');
    expect([name, /mail|google|subject|\bsub\b/i.test(fields)]).toEqual([name, false]);
  }
});

// Without this, a check that finds nothing would look like a set of safe schemas.
it.each<[string, z.ZodType]>([
  ['a loose object', z.looseObject({ id: z.literal('A') })],
  ['an object that drops unknown fields', z.record(z.string(), z.literal('A'))],
  ['a free string', z.strictObject({ id: z.string() })],
  ['a string with only a length', z.strictObject({ id: z.string().max(20) })],
  ['an unknown value', z.strictObject({ id: z.unknown() })],
  ['a list without a maximum', z.array(z.literal('A'))],
  ['a nested free string', z.array(z.union([z.null(), z.string()])).max(3)],
])('the check finds %s', (_, schema) => {
  expect(inspect(schema).open).not.toEqual([]);
});
