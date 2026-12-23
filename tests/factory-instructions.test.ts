import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const SKILL = '.claude/skills/next-task/SKILL.md';
const skill = read(SKILL);

/** The one command in backticks in the skill that starts with `start`. */
function commandFrom(start: string): string {
  const found = [...skill.matchAll(/`([^`\n]+)`/g)].flatMap(([, code]) =>
    code?.startsWith(start) ? [code] : [],
  );
  expect(found, `commands starting with ${start}`).toHaveLength(1);
  return found[0] ?? '';
}

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'bot-arena-factory-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

it.each([
  SKILL,
  '.claude/agents/builder.md',
  '.claude/agents/qa.md',
  '.claude/agents/reviewer.md',
  'CLAUDE.md',
  'docs/factory.md',
])('%s names only factory files and scripts that exist', (path) => {
  const named = [...read(path).matchAll(/\b(?:factory|scripts)\/[\w-]+\.\w+/g)].map(
    ([file]) => file,
  );

  expect(named.filter((file) => !existsSync(join(root, file)))).toEqual([]);
});

it('finds only the final decisions comments the owner’s account posted', () => {
  const [, heading] = /first line is the heading `([^`]+)`/.exec(skill) ?? [];
  expect(heading).toBeDefined();
  const comments = [
    { id: 1, body: '**Decisions so far**\n\n1. A default.', author_association: 'OWNER' },
    { id: 2, body: 'The `## Decisions shipped` comment comes later.', author_association: 'OWNER' },
    { id: 3, body: `${heading}\n\n1. A default.`, author_association: 'OWNER' },
    { id: 4, body: '## Proposed acceptance criteria\n\nAC1. Works.', author_association: 'OWNER' },
    ...['NONE', 'CONTRIBUTOR', 'COLLABORATOR'].map((author_association, i) => ({
      id: 5 + i,
      body: `${heading}\n\nNot from a run.`,
      author_association,
    })),
  ];
  // Answers `gh api … --jq=<expr>` from comments.json.
  const stub = `#!/bin/bash
for arg in "$@"; do
  case "$arg" in --jq=*) exec jq -r "\${arg#--jq=}" "$(dirname "$0")/comments.json" ;; esac
done
exit 1
`;
  writeFileSync(join(dir, 'gh'), stub, { mode: 0o755 });
  const search = commandFrom(
    "node scripts/gh-read.mjs 'repos/{owner}/{repo}/issues/<n>/comments",
  ).replace('<n>', '81');
  const run = (list: object[]) => {
    writeFileSync(join(dir, 'comments.json'), JSON.stringify(list));
    const { status, stdout, stderr } = spawnSync('bash', ['-c', search], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, PATH: `${dir}:${process.env['PATH']}` },
    });
    expect(status, stderr).toBe(0);
    return stdout;
  };

  expect(run(comments)).toBe('3\n');
  expect(run(comments.filter(({ id }) => id !== 3))).toBe('');
});

it('starts once, then rereads the skill and only then acts on it', () => {
  const step0 = skill.slice(skill.indexOf('\n## 0.'), skill.indexOf('\n## 1.'));
  const at = [
    'node factory/start.mjs --session $PPID',
    'After a merge, step 6 does it',
    'Reread all of it with the Read tool',
    "don't start again",
    'File approved proposals',
  ].map((text) => step0.indexOf(text));

  expect(at).not.toContain(-1);
  expect(at).toEqual([...at].sort((a, b) => a - b));
  expect(skill.split('factory/start.mjs')).toHaveLength(2);
});

it('merges and finishes with the commands, in that order, and only from main', () => {
  const at = [
    'git checkout main && git pull --ff-only && node factory/merge.mjs <pr> --issue <n> --check',
    "Comment the decisions on the task's issue",
    'the same command without `--check`, and never another way',
    '### 4b. Verify production',
    '### 5b. Reflect',
    'node factory/finish.mjs <merge commit> --session $PPID',
    'do what its last line says',
    'file a `factory,factory:p1` issue',
    'only then give the lock back',
  ].map((text) => skill.indexOf(text));

  expect(at).not.toContain(-1);
  expect(at).toEqual([...at].sort((a, b) => a - b));
});

it.each([SKILL, 'docs/factory.md', 'CLAUDE.md', '.claude/agents/builder.md'])(
  '%s neither replaces a run command nor repeats the owner’s list',
  (path) => {
    const text = read(path);

    expect(text).not.toMatch(/`gh pr merge [^`]*--squash/);
    expect(text).not.toMatch(/run-lock\.mjs take|gh run (?:watch|list)/);
    expect(text).not.toMatch(/\.claude\\?\/[^\n]*factory\\?\/[^\n]*\.github\\?\//);
  },
);

it('denies the plain merge command, and says what that doesn’t cover', () => {
  const settings = JSON.parse(read('.claude/settings.json')) as { permissions: { deny: string[] } };
  const docs = read('docs/factory.md');
  const merging = docs.slice(docs.indexOf('\n## Merging'), docs.indexOf('\n## Decisions and'));

  expect(settings.permissions.deny).toContain('Bash(gh pr merge:*)');
  for (const text of [
    'node factory/merge.mjs <pr> --issue <n>` is the approved way',
    "It doesn't cover:",
    '`gh api`',
    '**You merge as before**, on GitHub',
  ]) {
    expect(merging).toContain(text);
  }
});

it('docs/factory.md describes every label the skill uses, and the decisions comment', () => {
  const docs = read('docs/factory.md');
  const labels = [...skill.matchAll(/\bfactory:[a-z][a-z-]+\b/g)].map(([label]) => label);

  expect(labels).toContain('factory:decisions');
  expect(labels.filter((label) => !docs.includes(`\`${label}\``))).toEqual([]);
  expect(docs).toContain('`## Decisions shipped` comment');
});

it('creates the factory:decisions label with the others', () => {
  expect(read('factory/sync-issues.mjs')).toMatch(/labelColors = \{.*'factory:decisions': '\w{6}'/);
});
