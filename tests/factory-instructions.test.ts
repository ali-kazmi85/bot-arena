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

const AGENTS = ['builder', 'qa', 'reviewer'] as const;

it.each(
  AGENTS.flatMap((agent) =>
    (
      [
        ['removing its container with its storage', /`docker rm -f -v <name>`/g],
        ['other containers and volumes', /no other container or volume/g],
        ['downloading images and browsers', /Download no container image or browser/g],
        ['the local Postgres image', /`postgres:17` is local/g],
        ['waiting with pgrep', /Never wait with `while pgrep -f <name>`/g],
        ['leaving nothing running', /Leave nothing of yours running/g],
        ['refused commands', /Never try a refused command another way/g],
        ['Chromium only', /Chromium only,? until #36/g],
        ['text on Linux', /text is a little wider on Linux/gi],
        ['fonts', /measure after the fonts are ready/g],
        ['wrapping lines', /rely on where a line wraps/g],
        ['measuring before a scroll', /measure before anything scrolls/g],
      ] as const
    ).map(([rule, pattern]) => [agent, rule, pattern] as const),
  ),
)('the %s definition has the standing rule about %s once', (agent, _rule, pattern) => {
  expect(read(`.claude/agents/${agent}.md`).match(pattern)).toHaveLength(1);
});

it('the skill and the agent definitions stay short', () => {
  const words = [SKILL, ...AGENTS.map((agent) => `.claude/agents/${agent}.md`)].flatMap((path) =>
    read(path).split(/\s+/).filter(Boolean),
  );

  expect(words.length).toBeLessThanOrEqual(7600);
});

it.each([SKILL, ...AGENTS.map((agent) => `.claude/agents/${agent}.md`), 'docs/factory.md'])(
  '%s has no sentences or headings that run into what is before them',
  (path) => {
    const text = read(path)
      .replace(/^```[\s\S]*?^```/gm, '')
      .replace(/`[^`\n]+`/g, 'code');

    expect(text.match(/\S*[a-z)*][.!?:;][A-Z]\S*/g) ?? []).toEqual([]);
    expect(text.match(/^(?!#|\n).+\n#{1,6} .*/gm) ?? []).toEqual([]);
  },
);

it('limits the length of a brief, and says what doesn’t count', () => {
  const rule = skill.split('\n').filter((line) => line.includes('at most 300 words'));

  expect(rule).toHaveLength(1);
  for (const part of [
    'builder, QA or reviewer',
    'only what is special about this task',
    'the criteria table',
    'earlier findings',
    '`INPUT_SPACE`',
    '`INTEGRATIONS`',
    '`DECISIONS`',
  ]) {
    expect(rule[0]).toContain(part);
  }
});

it('the builder finds the cause first, and repeats new browser tests under load', () => {
  const builder = read('.claude/agents/builder.md');
  const [rules = '', report = ''] = builder.split('## Report format');
  const line = (start: string) => rules.split('\n').find((text) => text.startsWith(start));

  expect(line('- **Find the cause first.**')).toMatch(
    /Before a wait, a longer limit or a retry .* what the page did .* whether a player could hit it.* fix the page/,
  );
  expect(line('- **Stress-test.**')).toMatch(
    /Before the first report.* new and changed .* timing or layout 20 times.* one to two times as many workers .* cores \(fewer only if swap grows\).*--repeat-each=20 --workers=.*Report the counts/,
  );
  expect(report).toMatch(/^- repeats: .*<passed>\/<runs> with <number> workers$/m);
  expect(skill).toMatch(/first report has no full end-to-end run or no `repeats` line/);
});

it('the builder tests what a time limit or a cancel leaves behind', () => {
  const builder = read('.claude/agents/builder.md');
  const checks = builder.slice(
    builder.indexOf('\n## Self-check'),
    builder.indexOf('\n## Input-space tests'),
  );
  const rules = checks.split('\n').filter((line) => line.startsWith('**After a time limit'));

  expect(rules).toHaveLength(1);
  for (const part of [
    /time limit or cancel fires/,
    /connection, lock, file or process is released/,
    /the next use works/,
    /limit also fires when what it guards never started properly/,
  ]) {
    expect(rules[0]).toMatch(part);
  }
});

it('says once what a heavy suite is, and what an agent does without the turn', () => {
  const builder = read('.claude/agents/builder.md');
  const from = builder.indexOf('\n## Heavy suites\n');
  expect(from).not.toBe(-1);
  const section = builder.slice(from, builder.indexOf('\n## ', from + 1));

  expect(section).toMatch(
    /\*\*Heavy:\*\* a full `pnpm check` or `pnpm test:e2e`, .*repeats of a test, .*measures time\. \*\*Not heavy:\*\* .*a few other affected test files\. CI doesn't count/,
  );
  expect(section).toMatch(
    /^- \*\*You have the turn\*\* from a `SUITES: yes` .* until you report\./m,
  );
  expect(section).toMatch(
    /^- \*\*Without it\*\*, run none and never wait for it: .*leaves its fix uncommitted.*`not run \(no turn\)`.*gets the turn, it runs them, commits/m,
  );
  expect(builder).toMatch(/^- pnpm check: pass\|fail\|not run \(no turn\)$/m);

  for (const path of [SKILL, '.claude/agents/qa.md', '.claude/agents/reviewer.md']) {
    expect(read(path), path).toContain('**Heavy suites** in `.claude/agents/builder.md`');
    expect(read(path), path).toContain('`SUITES: yes`');
    expect(read(path), path).not.toContain('**Heavy:**');
  }
  expect(read('.claude/agents/reviewer.md')).toContain(
    'With `SUITES: yes` you may run `pnpm check`',
  );
});

it('gives one agent at a time the turn for heavy suites', () => {
  const from = skill.indexOf('**One heavy suite at a time.**');
  expect(from).toBeGreaterThan(-1);
  const [intro, ...cases] = skill.slice(from, skill.indexOf('\n\n', from)).split('\n');

  expect(intro).toMatch(/One agent at a time has the \*\*turn\*\* .* until it reports/);
  expect(intro).toMatch(/Every brief and message says `SUITES: yes` or `SUITES: no`/);
  expect(cases).toEqual([
    expect.stringMatching(/No verifier is running:\*\* yes for the builder/),
    expect.stringMatching(
      /Verifiers are running\*\* \(steps 3 and 4\): yes for QA, or for the reviewer if there is no QA\. No for the builder/,
    ),
    expect.stringMatching(
      /Every verifier launched has reported:\*\* yes for the builder, with the last findings\. If there are none, wait until it has reported, .*alone if it has uncommitted fixes/,
    ),
  ]);
  // A fix made without the turn is checked in full before the next round builds on it.
  expect(skill).toMatch(
    /the builder has reported after the last batch, with nothing uncommitted, and its gates passing if it committed anything\./,
  );
  expect(skill).toContain('a report without the turn may say `not run`');
  expect(read('docs/factory.md')).toContain('## One heavy suite at a time');
});

it('replaces a lost agent, and cleans up only what that agent left', () => {
  const from = skill.indexOf('**Replace a lost agent:**');
  expect(from).toBeGreaterThan(-1);
  const rule = skill.slice(from, skill.indexOf('\n## ', from));

  expectInOrder(rule, [
    'ended without a report',
    "can't be messaged",
    'silent for 2 hours (a verifier) or 6 (the builder)',
    'one background `sleep`',
    'Stop the agent',
    '`.claude/worktrees/agent-<id>`, by PID',
    'only processes its own output shows it started',
    '`bot-arena-<role>-<n>` (`docker rm -f -v`)',
    'Leave anything else running, and report it',
    'Launch a fresh one',
    'issue, branch and findings',
    "uncommitted changes are its predecessor's",
    'same role is lost twice in a run, go to **Blocked**',
  ]);
  expectInOrder(part('## Blocked'), [
    'uncommitted fixes',
    'once no verifier is running',
    '`git stash push -u -m "#<n>"`',
    'push it',
    'any gate not run and any stash',
  ]);
});

/** The part of the skill from the heading `start` to the heading `end`. */
const part = (start: string, end?: string) => {
  const from = skill.indexOf(`\n${start}`);
  expect(from, start).not.toBe(-1);
  return skill.slice(from, end === undefined ? undefined : skill.indexOf(`\n${end}`, from));
};

/** Expects `text` to hold each of `steps`, in this order. */
function expectInOrder(text: string, steps: string[]) {
  let from = 0;
  for (const step of steps) {
    const at = text.indexOf(step, from);
    expect(at, `"${step}" in its place`).not.toBe(-1);
    from = at + step.length;
  }
}

it('opens one draft PR in round 1, and sends a CI failure on with the round’s findings', () => {
  const verify = part('## 3.', '## 4.');

  // The only place that opens a PR.
  expect(skill.match(/`gh pr create /g)).toHaveLength(1);
  expectInOrder(verify, [
    '`git push -u origin HEAD`',
    'from round 1',
    '`gh pr list --head <branch> ',
    'isCrossRepository',
    '`gh pr create --draft ',
    "one of the round's findings",
    "doesn't count",
    'Each round:',
    '1. Push',
    '3. **The round passes**',
    'CI has passed',
    '4. Otherwise route findings to the builder',
    'a CI failure',
    'CI has finished',
  ]);
});

it('re-runs a CI failure that the branch didn’t cause, instead of spending a round or an attempt', () => {
  const verify = part('## 3.', '## 4.');
  const [rule = ''] = /^- \*\*If the branch didn't cause it:\*\*.*$/m.exec(verify) ?? [];

  expectInOrder(rule, [
    'commits nothing',
    're-run CI',
    'instead of starting a round or counting an attempt',
    'File an issue',
    'fails differently',
    'after 3 re-runs',
    '**Blocked**',
  ]);
  expect(verify).toContain('`gh run rerun <id> --failed`');
  expect(verify).toContain('latest CI result stands');
  expect(read('.claude/agents/builder.md')).toMatch(
    /didn't cause a CI failure, .* under NOTES .*same test fails in the same way .*known issue or on `main`.* a step that runs no tests failed/,
  );
});

it('merges only after CI has passed on the final commit and the PR is ready', () => {
  expect(skill.match(/`gh pr merge /g)).toHaveLength(1);
  expectInOrder(part('## 4.', '### 4b.'), [
    '`git push -u origin HEAD`',
    '`gh pr edit <pr> ',
    'CI must pass on the final commit before anything below',
    'Max 3 attempts',
    'Each fix made in this step is checked too, before anything below',
    'light re-check',
    'otherwise a review',
    '`gh pr ready <pr>`',
    'Factory and contract changes wait for a human',
    '`gh pr merge ',
  ]);
});

it('keeps the draft PR of a blocked run for the next one', () => {
  expectInOrder(part('## Blocked'), [
    "Don't open a PR",
    'leave it open, as a draft',
    '`gh pr ready <pr> --undo`',
    'link to the draft PR',
    'factory:blocked',
  ]);
});

it('docs/factory.md describes the draft PR and the short briefs', () => {
  const docs = read('docs/factory.md');

  expect(docs).toContain('opens a **draft PR** when its first round of QA and review starts');
  expect(docs).toMatch(/\*\*If the run ends in Blocked\*\*, the draft stays open/);
  expect(docs).toMatch(/only what is special about the task, in at most 300 words/);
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
