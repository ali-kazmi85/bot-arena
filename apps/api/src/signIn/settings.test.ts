import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockInstance } from 'vitest';
import { createApp } from '../app.ts';
import { signInFromEnv } from './settings.ts';

let log: MockInstance<typeof console.error>;
beforeEach(() => {
  log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  log.mockRestore();
});

const right = {
  GOOGLE_CLIENT_ID: '1234-abc.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 's3cret',
  SITE_URL: 'https://arena.example',
};

it.each([
  ['https://arena.example', 'https://arena.example'],
  ['https://arena.example/', 'https://arena.example'],
  ['https://arena.example:8443', 'https://arena.example:8443'],
  ['http://localhost:5173', 'http://localhost:5173'],
  ['http://127.0.0.1:5173', 'http://127.0.0.1:5173'],
])('with SITE_URL %s, players are at %s', (SITE_URL, siteUrl) => {
  expect(signInFromEnv({ ...right, SITE_URL })).toEqual({
    clientId: right.GOOGLE_CLIENT_ID,
    clientSecret: right.GOOGLE_CLIENT_SECRET,
    siteUrl,
  });
  expect(log).not.toHaveBeenCalled();
});

it.each([{}, { GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: '', SITE_URL: '' }])(
  'without any value, there is no sign-in and nothing to say',
  (env) => {
    expect(signInFromEnv(env)).toBeUndefined();
    expect(log).not.toHaveBeenCalled();
  },
);

describe('a value that is missing or wrong', () => {
  it.each([
    ...[
      '',
      'x',
      '1234-abc.apps.googleusercontent.com ',
      '"1234-abc.apps.googleusercontent.com"',
    ].map((value) => ['GOOGLE_CLIENT_ID', value]),
    ...['', ' s3cret', 's3cret\n', 's3cret s3cret', 's3crét', 's3cret'.repeat(100)].map((value) => [
      'GOOGLE_CLIENT_SECRET',
      value,
    ]),
    ...[
      '',
      'arena.example',
      'http://arena.example',
      'https://arena.example/play',
      'ftp://a.example',
    ].map((value) => ['SITE_URL', value]),
    ...['https://me:s3cret@arena.example', 'https://arena.example?', 'https://arena.example#x'].map(
      (value) => ['SITE_URL', value],
    ),
    ...['http://localhost.evil.example', ' https://arena.example', 'https://arena.example\n'].map(
      (value) => ['SITE_URL', value],
    ),
    ...['https://ARENA.example', 'javascript:alert(1)', 'https://'].map((v) => ['SITE_URL', v]),
  ] as [string, string][])('%s=%j turns sign-in off and is named in the log', (name, value) => {
    expect(signInFromEnv({ ...right, [name]: value })).toBe('invalid');
    const problem = value === '' ? 'is not set' : "doesn't look right";
    expect(log.mock.calls).toEqual([[`Sign-in: ${name} ${problem}. See docs/production.md.`]]);
  });
});

describe('the fake Google', () => {
  it.each([
    { FAKE_SIGN_IN: 'true' },
    { ...right, FAKE_SIGN_IN: 'true' },
    { FAKE_SIGN_IN: 'false' },
    { FAKE_SIGN_IN: '0' },
    { FAKE_SIGN_IN: ' ' },
    { FAKE_SIGN_IN: 'true', NODE_ENV: 'development' },
  ])('is refused with %j', (env) => {
    expect(() => signInFromEnv(env)).toThrow('FAKE_SIGN_IN is set');
  });

  it('can’t be reached through an address in a variable', () => {
    const found = signInFromEnv({
      ...right,
      GOOGLE_ISSUER: 'https://evil.example',
      ISSUER: 'https://evil.example',
    });
    expect(JSON.stringify(found)).not.toContain('evil');
  });
});

it.each([
  [undefined, 'not-configured'],
  ['invalid', 'invalid'],
  [{ clientId: 'id', clientSecret: 's3cret', siteUrl: 'https://arena.example' }, 'configured'],
] as const)('health says whether sign-in is set up, and no value', async (signIn, state) => {
  const text = await (await createApp({ signIn }).request('/api/health')).text();
  expect(JSON.parse(text)).toEqual({
    status: 'ok',
    commit: null,
    database: 'not-configured',
    signIn: state,
  });
});
