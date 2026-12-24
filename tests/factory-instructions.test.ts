import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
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

const deleting = [/delete/i, /only/i, /you created/i, /full path/i, /never.*variable/i];
const refused = [/never/i, /refused/i, /another way/i, /exact command/i, /reason/i, /finish/i];
const ownCommand = /command of its own/i;

it.each([
  ['builder', 'repo files', [/files in the repo/i, /\bWrite or Edit\b/]],
  [
    'builder',
    'risky steps',
    [
      ownCommand,
      /optional/i,
      /risky/i,
      /download/i,
      /compiled/i,
      /simulation/i,
      /break/i,
      /delet/i,
    ],
  ],
  ['builder', 'deleting', deleting],
  ['builder', 'refused commands', refused],
  ['qa', 'deleting', [...deleting, ownCommand]],
  ['qa', 'refused commands', [...refused, /FAIL/, /BUGS/]],
  ['reviewer', 'deleting', [...deleting, ownCommand]],
  ['reviewer', 'refused commands', refused],
])('the %s definition has the rule about %s', (agent, _rule, parts) => {
  // One list item or paragraph has to hold the whole rule, however its lines are wrapped.
  const items = read(`.claude/agents/${agent}.md`)
    .split(/\n\s*(?:\n|(?=(?:-|\d+\.) ))/)
    .map((item) => item.replace(/\s+/g, ' '));

  expect(items.filter((item) => parts.every((part) => part.test(item)))).toHaveLength(1);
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

it('sees whether a pull changed the skill', () => {
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@localhost', ...args], {
      cwd: dir,
      encoding: 'utf8',
    }).trim();
  const commit = (path: string, content: string) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
    git('add', '.');
    git('commit', '-qm', 'change', '--no-gpg-sign');
    return git('rev-parse', 'HEAD');
  };
  const changedSince = (sha: string) =>
    spawnSync('bash', ['-c', commandFrom('git diff --quiet').replace('<noted SHA>', sha)], {
      cwd: dir,
    }).status;
  git('init', '-q');

  const before = commit(SKILL, 'old');
  const other = commit('README.md', 'other');
  expect(changedSince(before)).toBe(0);
  commit(SKILL, 'new');
  expect(changedSince(other)).toBe(1);
});

it('takes the lock once, then pulls, rereads the skill and only then acts on it', () => {
  const step0 = skill.slice(skill.indexOf('\n## 0.'), skill.indexOf('\n## 1.'));
  const at = [
    'run-lock.mjs take',
    'Note `git rev-parse HEAD`',
    'git pull --ff-only',
    'git diff --quiet',
    "don't take the lock again",
    'File approved proposals',
  ].map((text) => step0.indexOf(text));

  expect(at).not.toContain(-1);
  expect(at).toEqual([...at].sort((a, b) => a - b));
  expect(skill.split('run-lock.mjs take')).toHaveLength(2);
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
