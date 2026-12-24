import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '..');
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');

const example = read('env.example')
  .split('\n')
  .filter((line) => line !== '' && !line.startsWith('#'));
const names = example.map((line) => line.replace(/=.*/, ''));
const production = read('docs/production.md');

it('env.example lists every variable the code reads, and no values', () => {
  const code = globSync('{apps,packages}/*/{src,dev,e2e}/**/*.{ts,tsx}', {
    cwd: root,
    exclude: ['**/node_modules/**'],
  }).map(read);
  const used = code.flatMap((text) =>
    [...text.matchAll(/(?:\benv\['|portFromEnv\(')([A-Z_]+)'/g)].map(([, name]) => name ?? ''),
  );
  // Set by Vercel, CI, Playwright and Node.js hosts, not for this project.
  const ours = used.filter((name) => !/^(VERCEL|CI$|NODE_ENV$|TEST_|E2E_)/.test(name));

  expect(ours).toContain('DATABASE_URL_UNPOOLED');
  expect([...new Set(ours)].filter((name) => !names.includes(name))).toEqual([]);
  for (const line of example) expect(line).toMatch(/^[A-Z_]+=$/);
});

it("production.md says where each of the owner's variables goes", () => {
  const needed = names.filter((name) => /^(DATABASE_URL|GOOGLE_|SITE_URL)/.test(name));

  expect(needed).toHaveLength(5);
  for (const name of needed) {
    expect(production).toMatch(
      new RegExp(`^\\| \`${name}\` \\|.*\\*\\*Production only\\*\\*`, 'm'),
    );
  }
  expect(production).toContain('Enable access to System Environment Variables');
  expect(production).not.toMatch(/postgres(ql)?:\/\/\w/);
});
