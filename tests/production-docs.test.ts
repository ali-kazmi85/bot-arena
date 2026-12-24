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
  // Only these three have to be hidden in Vercel.
  const types = [...production.matchAll(/^\| `([A-Z_]+)` \|.*\| (Secret|Config) \|$/gm)];
  const secrets = types.filter(([, , type]) => type === 'Secret').map(([, name]) => name);
  expect(types).toHaveLength(6);
  expect(secrets).toEqual(['DATABASE_URL_UNPOOLED', 'DATABASE_URL', 'GOOGLE_CLIENT_SECRET']);
});

it('production.md has every message that updating the database can end with', () => {
  const code = ['migrations', 'migrationError'].map((name) =>
    read(`apps/api/src/database/${name}.ts`),
  );
  const refusals = [...code.join('').matchAll(/new Refusal\(\s*(['`])(.*?)\1/g)].map(
    ([, , message]) => message ?? '',
  );
  expect(refusals).toHaveLength(4);
  for (const message of refusals) {
    // Without the numbers and names, up to where the details begin.
    const [text] = message.replace(/^\$\{[^}]*\}/, '…').split(/ \(\$|[.:]/);
    expect(production, message).toContain(`\`${text ?? ''}\``);
  }
});

it('production.md helps with a redeployed commit and with an old Corepack', () => {
  expect(production).toContain('`commit` should be the commit you deployed.');
  expect(production).not.toContain('should be the latest commit');
  expect(production).toMatch(
    /^\| `Cannot find matching keyid` \|.*\]\(https:\/\/vercel\.com\/docs\/errors\/error-list#corepack-cannot-find-matching-keyid\)/m,
  );
});

it('production.md has what the factory needs to check the live site', () => {
  // Exactly one status line, because `/next-task` looks for it.
  expect(production.match(/^Status:.*$/gm)).toEqual(['Status: live']);
  // An origin only, so that a path can be put after it.
  expect(production).toMatch(/^- \*\*URL:\*\* https:\/\/[a-z0-9-]+\.vercel\.app$/m);
  expect(production).toMatch(
    /^- \*\*Commit status to wait for:\*\* `Vercel`, with the state `success`, on the merge commit$/m,
  );
});

it('production.md keeps the database away from previews and copies', () => {
  expect(production).toMatch(/^\| Environments \| \*\*Production only\*\*/m);
  expect(production).toMatch(
    /^\| Create Database Branch For Deployment \| \*\*Untick both Preview and Production\.\*\*/m,
  );
  expect(production).toMatch(/^\| Sensitive \| On \|$/m);
  expect(production).toMatch(/^\| Connection name \| Empty\./m);
});

it('production.md warns not to delete the database when connecting it again', () => {
  expect(production).toMatch(
    /remove only the project's connection .*\*\*Don't delete the database\*\*.* Then redeploy/,
  );
});

it.each([
  ['`57P01`, `57P03` or `53300`', /Wait a minute and redeploy/],
  [
    '`DEPTH_ZERO_SELF_SIGNED_CERT`, `UNABLE_TO_VERIFY_LEAF_SIGNATURE`',
    /copy the string again\. Don't turn the check off/,
  ],
  [
    '`the database stopped answering` again, with the same migration',
    /Redeploying doesn't help\. Put `--> statement-breakpoint` between them/,
  ],
  [
    '`… migration(s) would be skipped, so none were applied`',
    /date of an old one was changed in `apps\/api\/migrations\/meta\/_journal\.json`: restore the date/,
  ],
])('production.md says what to do about %s', (message, advice) => {
  const rows = production.split('\n').filter((line) => line.startsWith(`| ${message}`));

  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatch(advice);
});
