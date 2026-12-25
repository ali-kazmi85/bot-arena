import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { explained } from './explained.ts';

const read = (path: string | URL) => readFileSync(path, 'utf8');
const all = (text: string, pattern: RegExp) =>
  Array.from(text.matchAll(pattern), ([, found = '']) => found);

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
  const folder = new URL('../src/signIn/', import.meta.url);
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
  expect(lines.toSorted()).toEqual([
    'Sign-in: ${problem} See docs/production.md.',
    'Sign-in: could not remove old sessions (${codeOf(error)}).',
    'Sign-in: failed (${reason}).',
  ]);
  expect(explained('could not remove old sessions (…)')).toHaveLength(1);
  expect(explained('is not set')).toHaveLength(1);
  expect(explained("doesn't look right")).toHaveLength(1);
});
