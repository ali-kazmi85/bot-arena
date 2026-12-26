import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it, vi } from 'vitest';
import { signInFromEnv } from '../src/signIn/settings.ts';
import { explained } from './explained.ts';

const read = (path: string | URL) => readFileSync(path, 'utf8');
const all = (text: string, pattern: RegExp) =>
  Array.from(text.matchAll(pattern), ([, found = '']) => found);

const folder = new URL('../src/signIn/', import.meta.url);

/** The libraries that sign players in. The second one is the first one's own dependency. */
const client = import.meta.resolve('openid-client');
const libraries = [client, import.meta.resolve('oauth4webapi', client)];

it('docs/production.md explains every code that the sign-in libraries have, once', () => {
  const codes = libraries.flatMap((url) =>
    all(read(fileURLToPath(url)), /'((?:OAUTH|ERR)_[A-Z_]+)'/g),
  );
  expect(new Set(codes).size).toBeGreaterThan(20);
  for (const code of new Set(codes)) expect(explained(`at Google: ${code}`), code).toHaveLength(1);
});

it('and those of a connection that fails', () => {
  for (const code of [
    ...['ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT', 'EPIPE'],
    ...['UND_ERR_SOCKET', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'unknown'],
  ]) {
    expect(explained(`at Google: ${code}`), code).toHaveLength(1);
  }
  expect(explained('here: unknown')).toHaveLength(1);
  expect(explained('at Google: OAUTH_SOMETHING_NEW')).toEqual([]);
});

it('and every other reason and line that sign-in logs', () => {
  const sources = readdirSync(folder)
    .filter((name) => !name.endsWith('.test.ts'))
    .map((name) => read(new URL(name, folder)));
  const calls = sources.flatMap((text) => all(text, /\bfail\(c, [^']*?, ([^;]+?)\);?\n/g));
  // None is written in a way that this doesn't find.
  expect(calls).toHaveLength(sources.join('').split('fail(c,').length - 1);
  const reasons = calls.map((call) => /'([^']+)'\)*$/.exec(call)?.[1] ?? call);
  const fixed = new Set(reasons.filter((reason) => !reason.startsWith('reasonFor(')));
  expect(fixed.size).toBeGreaterThan(3);
  for (const reason of fixed) expect(explained(reason), reason).toHaveLength(1);

  // Each line that is logged, up to what changes in it.
  const lines = sources.flatMap((text) => all(text, /console\.\w+\(`([^`]+)`\)/g));
  expect(lines).toHaveLength(sources.join('').split('console.').length - 1);
  expect(lines.toSorted()).toEqual([
    'Sign-in: ${problem} See docs/production.md.',
    'Sign-in: could not remove old sessions (${codeOf(error)}).',
    'Sign-in: failed (${reason}).',
  ]);
  expect(explained('could not remove old sessions (…)')).toHaveLength(1);
});

it('and every problem with the settings', () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const names = ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'SITE_URL'];
  for (const value of ['', ' ', 'http://arena.example', 'https://arena.example/play']) {
    signInFromEnv({ OTHER: 'x', ...Object.fromEntries(names.map((name) => [name, value])) });
    for (const name of names) signInFromEnv({ [name]: value });
  }
  const lines = log.mock.calls.flat().map(String);
  log.mockRestore();
  const problems = lines.map(
    (line) => /^Sign-in: ([A-Z_]+) (.+)\. See docs\/production\.md\.$/.exec(line) ?? [line],
  );
  expect(new Set(problems.map(([, name]) => name))).toEqual(new Set(names));
  // One of each kind that there is in the code, so a new one has to be tried above.
  const kinds = read(new URL('settings.ts', folder)).split('`${name} ').length - 1;
  expect(new Set(problems.map(([, , problem]) => problem)).size).toBe(kinds);
  for (const [line, , problem = ''] of problems) {
    expect(explained(problem), line).toHaveLength(1);
  }
});
