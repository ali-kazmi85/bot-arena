import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { apiExamples } from '../../fixtures/index.ts';
import { apiErrors, endpoints } from '../../src/index.ts';
import type { Endpoint, EndpointName } from '../../src/index.ts';

const names = Object.keys(endpoints) as EndpointName[];
const docs = (path: string) => readFileSync(join(import.meta.dirname, '../..', path), 'utf8');

/** Checks a value as it arrives: as JSON, and complete, so that parsing it changes nothing. */
function expectValid(schema: Endpoint['response']['body'], value: unknown) {
  const received: unknown = JSON.parse(JSON.stringify(value));
  const { error, data } = schema.safeParse(received);
  expect(error).toBeUndefined();
  expect(data).toEqual(received);
}

describe.each(names)('%s', (name) => {
  const endpoint: Endpoint = endpoints[name];
  const { request, success, errors } = apiExamples[name];

  it('has a valid example of its request', () => {
    const parts = ['params', 'query', 'body'] as const;
    expect(Object.keys(request).sort()).toEqual(parts.filter((part) => endpoint[part]).sort());
    for (const part of parts) {
      expect(endpoint[part]?.safeParse(request[part]).error).toBeUndefined();
    }
  });

  it('has valid examples of its successful response', () => {
    expect(success).not.toEqual([]);
    for (const body of success) expectValid(endpoint.response.body, body);
  });

  it('has a valid example of each of its errors', () => {
    expect(Object.keys(errors).sort()).toEqual([...endpoint.errors].sort());
    for (const code of endpoint.errors) {
      expectValid(apiErrors[code].body, (errors as Record<string, unknown>)[code]);
    }
  });

  it('has the errors that its access, method and request call for', () => {
    const { access, method, params, query, body, response } = endpoint;
    // A page load answers a failure with a redirect, because nobody would read an error body.
    const redirects = response.status === 302;
    const expected = {
      internal: !redirects,
      'rate-limited': !redirects,
      'signed-out': access !== 'public',
      'cross-site': method !== 'GET',
      'invalid-request': name !== 'signInCallback' && Boolean(params ?? query ?? body),
      'invalid-json': Boolean(body),
      'body-too-large': Boolean(body),
      'not-found': Boolean(params),
    };
    for (const [code, has] of Object.entries(expected)) {
      expect([code, (endpoint.errors as readonly string[]).includes(code)]).toEqual([code, has]);
    }
  });
});

it('uses every error, each with an error status', () => {
  const used = new Set(names.flatMap((name): readonly string[] => endpoints[name].errors));
  expect([...used].sort()).toEqual(Object.keys(apiErrors).sort());
  for (const { status } of Object.values(apiErrors)) {
    expect(status).toBeGreaterThanOrEqual(400);
    expect(status).toBeLessThan(600);
  }
});

it('has an example of every ranking status', () => {
  const statuses = apiExamples.getVersion.success.map(({ ranking }) => ranking.status);
  expect(new Set(statuses)).toEqual(new Set(['ranking', 'ranked', 'failed']));
});

const all = names.map((name) => endpoints[name]);

it("has every endpoint in the PRD's table, with its access", () => {
  const rows = [
    ...docs('../../docs/Bot Arena PRD.md').matchAll(/^\| `(\w+) (\/api\S*)` .*\| (.+) \|$/gm),
  ];
  expect(rows).toHaveLength(7);
  for (const [, method, path = '', access] of rows) {
    const plain = path.replace(/\?.*/, '').replace('{id}', ':id');
    const found = all.find((one) => one.method === method && one.path === plain);
    const words = { Public: 'public', 'Signed in': 'signed-in', Owner: 'owner' };
    // A built-in bot's trace has no owner to sign in, and ADR-009 makes it public.
    const expected = plain.endsWith('/trace') ? 'owner-or-built-in' : words[access as 'Owner'];
    expect([path, found?.access]).toEqual([path, expected]);
  }
});

it('lists the same endpoints and access in API.md', () => {
  const rows = [...docs('API.md').matchAll(/^\| `(\w+) (\/api[^`?]*)\S*`\s*\| (\S+)\s*\|/gm)];
  expect(rows.map(([, method, path, access]) => ({ method, path, access }))).toEqual(
    all.map(({ method, path, access }) => ({ method, path, access })),
  );
});
