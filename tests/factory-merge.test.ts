import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { expect, it, vi } from 'vitest';
import { merge } from '../factory/merge.mjs';
import { OWNER_ONLY, isOwnerOnly } from '../factory/owner-only.mjs';
import { testTimes } from '../factory/slow-check.mjs';
import TestLimits from '../factory/test-limits.mjs';

const root = resolve(import.meta.dirname, '..');
const HEAD = 'a'.repeat(40);
const NEXT = 'b'.repeat(40);
const MERGED = 'c'.repeat(40);
const REPO = 'https://github.com/o/r';

type Times = { seconds: number; main: number[]; tests: [string, number, number][] };

// Measured in the CI runs of these PRs: the `Run pnpm check` step, the same step in the last five
// passed runs on `main` before it, and the tests closest to their limits. Their logs show how long
// each test took but not its limit, which is the one in the code at that commit.
const RECORDED = {
  // Run 51199279556. "words, wrong words and braces" is what then timed out on main (#80).
  '#13': {
    seconds: 246,
    main: [133, 130, 118, 117, 149],
    tests: [
      ['words, wrong words and braces', 4641, 5000],
      ['export const now = Date.now();', 4627, 5000],
      ['pnpm check fails on a failing unit test in any package', 95_823, 120_000],
    ],
  },
  // Run 51261893935.
  '#61': {
    seconds: 129,
    main: [140, 129, 101, 133, 130],
    tests: [['pnpm check fails on a type error in any package', 42_968, 120_000]],
  },
  // Run 51276742234.
  '#14': {
    seconds: 100,
    main: [133, 97, 140, 129, 101],
    tests: [['pnpm check fails on a type error in any package', 33_592, 120_000]],
  },
  // Run 51290025839: a slow machine, not a slow change.
  '#16': {
    seconds: 151,
    main: [124, 133, 97, 140, 129],
    tests: [['pnpm check fails on a type error in any package', 49_846, 120_000]],
  },
} satisfies Record<string, Times>;

const limitsLine = (tests: Times['tests']) =>
  `test limits: ${JSON.stringify(tests.map(([test, ms, limitMs]) => ({ test, ms, limitMs })))}`;
const inLog = (...lines: string[]) =>
  lines.map((line) => `2026-12-23T07:33:37.8702768Z ${line}\n`).join('');

const pullRequest = {
  state: 'OPEN',
  isDraft: false,
  url: `${REPO}/pull/9`,
  baseRefName: 'main',
  headRefOid: HEAD,
  isCrossRepository: false,
  closingIssuesReferences: [{ url: `${REPO}/issues/14` }],
  body: 'Closes #14',
  mergeCommit: null as { oid: string } | null,
};

/** A PR that can be merged, on a GitHub where `change` differs. */
function github(change: Partial<ReturnType<typeof defaults>> = {}) {
  return { ...defaults(), ...change };
}
const defaults = () => ({
  pr: {} as object,
  /** What the PR is when it's read again, right before merging. */
  later: {} as object,
  files: [['packages/match-cli/src/cli.ts']],
  changedFiles: undefined as number | undefined,
  ci: [{ sha: HEAD, status: 'completed', conclusion: 'success' as string | null }],
  times: RECORDED['#14'],
  log: undefined as string | undefined,
  /** The part of a call's arguments that makes it fail. */
  down: undefined as string | undefined,
  merged: true,
  /** GitHub can't be read any more once the merge was asked for. */
  lost: false,
  /** Every read fails the first time. */
  flaky: false,
  ownCode: '',
});

function run(hub: ReturnType<typeof github>, args = ['9', '--issue', '14']) {
  const said: string[] = [];
  const merges: string[][] = [];
  let views = 0;
  let dropped = '';
  const lines = (values: unknown[]) => values.map((value) => `${JSON.stringify(value)}\n`).join('');
  const step = (job: number, seconds: number) =>
    lines([
      { job, from: '2026-12-23T07:00:00Z', to: new Date(Date.UTC(2026, 11, 23, 7, 0, seconds)) },
    ]);
  const gh = (call: string[]) => {
    const text = call.join(' ');
    if (text.startsWith('pr merge')) {
      merges.push(call);
      if (hub.down === 'pr merge') throw new Error('gh pr merge failed: no');
      return '';
    }
    const down = hub.down !== undefined && text.includes(hub.down);
    if (down || (hub.lost && merges.length > 0)) throw new Error('GitHub is down');
    if (hub.flaky && dropped !== text) {
      dropped = text;
      throw new Error('connection reset');
    }
    dropped = '';
    if (text.startsWith('pr view')) {
      const pr = { ...pullRequest, changedFiles: hub.changedFiles ?? hub.files.length, ...hub.pr };
      if (++views > 1) Object.assign(pr, hub.later);
      const done = merges.length > 0 && hub.merged;
      return JSON.stringify({
        ...pr,
        ...(done && { state: 'MERGED', mergeCommit: { oid: MERGED } }),
      });
    }
    if (text.includes('/files?')) return lines(hub.files);
    if (text.includes(`head_sha=${HEAD}&event=pull_request`)) {
      return lines(hub.ci.map((ci, i) => ({ id: 100 + i, url: 'https://ci', ...ci })));
    }
    if (text.includes('head_sha=')) return '';
    if (text.includes('status=success')) return lines(hub.times.main.map((_, i) => i));
    if (text.includes('/logs'))
      return hub.log ?? inLog('$ vitest run', limitsLine(hub.times.tests));
    const id = Number(/runs\/(\d+)\/jobs/.exec(text)?.[1]);
    const seconds = id < 100 ? hub.times.main[id] : hub.times.seconds;
    if (seconds !== undefined) return step(id, seconds);
    throw new Error(`unexpected gh ${text}`);
  };
  const git = (call: string[]) => {
    if (hub.down === call[0]) throw new Error('GitHub is down');
    return call[0] === 'diff' ? hub.ownCode : '';
  };
  const code = merge(args, { gh, git, say: (line) => said.push(line) });
  return { code, merges, out: said.join('\n') };
}

function expectRefused({ code, merges, out }: ReturnType<typeof run>, why: string) {
  expect(code, out).toBe(1);
  expect(out).toContain('merge: refused: ');
  expect(out).toContain(why);
  expect(merges).toEqual([]);
}

it('squashes exactly the checked commit and deletes the branch', () => {
  const { code, merges, out } = run(github());

  expect(code, out).toBe(0);
  expect(merges).toEqual([
    ['pr', 'merge', '9', '--squash', '--delete-branch', '--match-head-commit', HEAD],
  ]);
  expect(out).toBe(`merge: merged #9 as ${MERGED}`);
});

it('only says whether it would merge with --check', () => {
  const { code, merges, out } = run(github(), ['9', '--issue', '14', '--check']);

  expect(code).toBe(0);
  expect(out).toBe(`merge: #9 can be merged at ${HEAD}`);
  expect(merges).toEqual([]);
});

const closes = (url: string) => ({ closingIssuesReferences: [{ url }] });
it.each<[string, object, string]>([
  ['is merged already', { state: 'MERGED', mergeCommit: { oid: MERGED } }, `MERGED as ${MERGED}`],
  ['is closed', { state: 'CLOSED' }, "isn't open but CLOSED"],
  ['is a draft', { isDraft: true }, 'a draft'],
  ['comes from a fork', { isCrossRepository: true }, "isn't in this repo"],
  ['merges into another branch', { baseRefName: 'next' }, 'into next, not main'],
  ['closes nothing', { closingIssuesReferences: [] }, "doesn't close #14"],
  ['closes another issue', closes(`${REPO}/issues/140`), "doesn't close #14"],
  ['closes that number elsewhere', closes('https://github.com/o/x/issues/14'), "doesn't close #14"],
  ['has no head commit', { headRefOid: '' }, 'no head commit'],
])('refuses a PR that %s, at first or right before merging', (_, pr, why) => {
  expectRefused(run(github({ pr })), why);
  expectRefused(run(github({ later: pr })), why);
});

const ci = (status: string, conclusion: string | null = null, sha = HEAD) => ({
  sha,
  status,
  conclusion,
});
it.each<[string, ReturnType<typeof ci>[], string]>([
  ['is queued', [ci('queued')], 'still queued'],
  ['is running', [ci('in_progress')], 'still in_progress'],
  ['is running again', [ci('completed', 'success'), ci('in_progress')], 'still in_progress'],
  ['failed', [ci('completed', 'failure')], 'ended as failure'],
  ['was cancelled', [ci('completed', 'cancelled')], 'ended as cancelled'],
  ['was skipped', [ci('completed', 'skipped')], 'ended as skipped'],
  ['is missing', [], 'no CI run exists'],
  ['passed on another commit', [ci('completed', 'success', NEXT)], 'no CI run exists'],
])('refuses when CI %s', (_, runs, why) => {
  expectRefused(run(github({ ci: runs })), why);
});

it('refuses a commit pushed after CI passed, at any moment', () => {
  expectRefused(
    run(github({ pr: { headRefOid: NEXT } })),
    `no CI run exists for the head commit ${NEXT}`,
  );
  expectRefused(run(github({ later: { headRefOid: NEXT } })), 'a new commit was pushed meanwhile');
  // Even later, GitHub itself refuses, because of --match-head-commit.
  const { code, out } = run(github({ down: 'pr merge', merged: false }));
  expect(code).toBe(1);
  expect(out).toContain('#9 is OPEN, not merged: gh pr merge failed');
});

it.each([
  '.claude/settings.json',
  '.claude/skills/next-task/SKILL.md',
  '.CLAUDE/agents/qa.md',
  '.claude',
  'factory/merge.mjs',
  'factory/owner-only.mjs',
  'factory/new/file.sh',
  'Factory/next.sh',
  'factory',
  '.github/workflows/ci.yml',
  'CLAUDE.md',
  'claude.md',
  'docs/factory.md',
  'docs',
  'packages/contracts/src/index.ts',
  'packages/contracts',
  'packages',
  'scripts/run-lock.mjs',
  'scripts/process-lock.mjs',
  'scripts/gh-read.mjs',
  'ſcripts/gh-read.mjs',
])('leaves a change to %s to the owner, under either name of a renamed file', (path) => {
  for (const file of [[path], [path, 'src/a.ts'], ['src/a.ts', path]]) {
    const { code, merges, out } = run(github({ files: [['README.md'], file] }));

    expect(code, out).toBe(3);
    expect(out).toBe(`merge: waits for the owner, it changes ${path}`);
    expect(merges).toEqual([]);
  }
});

it.each([
  'docs/factory.md.txt',
  'docs/architecture.md',
  'packages/contracts-test/a.ts',
  'packages/engine/factory/a.ts',
  'scripts/port.ts',
  'a/.claude.ts',
  'factory.ts',
  'é漢/a b.ts',
])('merges a change to %s', (path) => {
  expect(run(github({ files: [[path]] })).code).toBe(0);
});

it('says why a PR for the owner isn’t ready for them either', () => {
  const { code, out } = run(github({ files: [['CLAUDE.md']], ci: [ci('completed', 'failure')] }));

  expect(code).toBe(1);
  expect(out).toContain('waits for the owner');
  expect(out).toContain('ended as failure');
});

it('refuses when GitHub doesn’t list every changed file', () => {
  expectRefused(run(github({ changedFiles: 3001 })), "1 of the PR's 3001 changed files");
  expectRefused(run(github({ files: [] })), "0 of the PR's 0 changed files");
});

it('refuses #13’s recorded timings, by the total time and by its tests', () => {
  const { tests } = RECORDED['#14'];
  const both = run(github({ times: RECORDED['#13'] }));
  expectRefused(both, 'pnpm check took 246 s, over 1.5 times the median on main (130 s;');
  expect(both.out).toContain('"words, wrong words and braces" took 4641 of its 5000 ms');

  expectRefused(run(github({ times: { ...RECORDED['#13'], tests } })), 'pnpm check took 246 s');
  expectRefused(
    run(github({ times: { ...RECORDED['#14'], tests: RECORDED['#13'].tests } })),
    'took 4641 of its 5000 ms',
  );
});

it.each(['#61', '#14', '#16'] as const)('doesn’t refuse %s’s recorded timings', (task) => {
  const { code, out } = run(github({ times: RECORDED[task] }));

  expect(code, out).toBe(0);
});

it('accepts a slow result with a reason in the PR for exactly this commit', () => {
  const slow = (body: string) => run(github({ times: RECORDED['#13'], pr: { body } }));
  const line = (sha: string, why = 'the runner was slow') =>
    `Closes #14\r\n\r\nSlow CI accepted for ${sha}: ${why}\r\nMore.`;

  const accepted = slow(line(HEAD.slice(0, 12)));
  expect(accepted.code, accepted.out).toBe(0);
  expect(accepted.out).toContain('slow, but accepted (the runner was slow): pnpm check took 246 s');
  expect(slow(line(HEAD)).code).toBe(0);

  expect(slow(`${line(NEXT, 'an older one')}\n${line(HEAD)}`).code).toBe(0);

  for (const body of [line(NEXT), line('aaa'), line(HEAD, ' '), `> ${line(HEAD).slice(14)}`]) {
    expectRefused(slow(body), 'gh run rerun 100');
  }
});

it.each([
  ['no line with the limits', inLog('$ vitest run'), 'merge main into it and push'],
  ['no tests on it', inLog('test limits: []'), "doesn't show how close"],
  ['broken JSON', inLog('test limits: ['), 'JSON'],
  ['a test without a limit', inLog('test limits: [{"test":"a","ms":1}]'), "doesn't show how close"],
  ['something else there', inLog('test limits: null'), "doesn't show how close"],
  ['nothing', '', "doesn't show how close"],
])('refuses, whatever the reason in the PR, when the log has %s', (_, log, why) => {
  const pr = { body: `Slow CI accepted for ${HEAD}: fine` };

  expectRefused(run(github({ log, pr })), why);
});

it('refuses when there is too little on main to compare with', () => {
  const times = { ...RECORDED['#14'], main: [100, 100] };

  expectRefused(run(github({ times })), 'fewer than 3 runs on main');
});

it.each([
  'fetch',
  'diff',
  'pr view',
  '/files?',
  'head_sha=',
  'status=success',
  'runs/100/jobs',
  'runs/0/jobs',
  '/logs',
])('refuses when GitHub can’t be read (%s)', (down) => {
  expectRefused(run(github({ down })), 'GitHub is down');
});

it('reads again when a connection drops, but never merges again', () => {
  const { code, out } = run(github({ flaky: true }));
  expect(code, out).toBe(0);

  expect(run(github({ down: 'pr merge', merged: false })).merges).toHaveLength(1);
});

it('refuses to run a merge script that isn’t main’s', () => {
  expectRefused(run(github({ ownCode: 'factory/merge.mjs\n' })), 'switch to main and pull');
});

it('reports a merge even if gh fails afterwards', () => {
  const { code, out } = run(github({ down: 'pr merge' }));

  expect(code).toBe(0);
  expect(out).toContain('merged, but cleaning up failed');
  expect(out).toContain(`merged #9 as ${MERGED}`);
});

it('says so when it can’t tell whether the PR merged', () => {
  const { code, merges, out } = run(github({ lost: true }));

  expect(code).toBe(1);
  expect(merges).toHaveLength(1);
  expect(out).toBe(
    "merge: can't tell whether #9 merged (gh pr view 9 --json state,mergeCommit): GitHub is down",
  );
});

it.each([
  { args: [] },
  { args: ['9'] },
  { args: ['9', '--issue'] },
  { args: ['0', '--issue', '14'] },
  { args: ['9/files', '--issue', '14'] },
  { args: ['٩', '--issue', '14'] },
  { args: ['9', '--issue', '14; id'] },
  { args: ['9', '--issue', '14', '--admin'] },
  { args: ['9', '--issue', '14', '--check', 'more'] },
])('refuses the arguments $args', ({ args }) => {
  const { code, merges, out } = run(github(), args);

  expect(code).toBe(2);
  expect(out).toContain('nothing was merged. Run it again as');
  expect(merges).toEqual([]);
});

it('lists everything that the run’s commands and the test times depend on', () => {
  const found = new Set<string>();
  const visit = (file: string) => {
    if (found.has(file)) return;
    found.add(file);
    const text = readFileSync(join(root, file), 'utf8');
    for (const [, path = ''] of text.matchAll(
      /(?:from |import\.meta\.dirname, )'(\.[^']+\.mjs)'/g,
    )) {
      visit(relative(root, resolve(root, dirname(file), path)));
    }
  };
  ['start', 'merge', 'finish', 'test-limits'].forEach((name) => {
    visit(`factory/${name}.mjs`);
  });

  expect([...found]).toContain('scripts/process-lock.mjs');
  expect([...found].filter((file) => !isOwnerOnly(file))).toEqual([]);
  expect(OWNER_ONLY).toEqual(
    expect.arrayContaining(['.claude', '.github', 'CLAUDE.md', 'docs/factory.md', 'factory']),
  );
});

it('prints the tests closest to their limits in a form the merge reads', () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  const test = (fullName: string, duration: number | undefined, timeout: number) => ({
    fullName,
    options: { timeout },
    diagnostic: () => (duration === undefined ? undefined : { duration }),
  });
  const tests = [
    test('skipped', undefined, 100),
    test('no limit', 900, 0),
    ...[10, 20, 30, 40, 50].map((ms) => test(`${ms} ms`, ms, 1000)),
    test('close "to"\nits é limit', 89.6, 100),
  ];
  const module = { relativeModuleId: 'a.test.ts', children: { allTests: () => tests } };
  new TestLimits().onTestRunEnd([module] as never);
  const printed = String(log.mock.calls[0]?.[0]);
  log.mockRestore();

  const times = testTimes(inLog(printed));
  expect(times).toHaveLength(5);
  expect(times[0]).toEqual({ test: 'a.test.ts > close "to"\nits é limit', ms: 90, limitMs: 100 });
});

// Answers as `gh api … --jq=<expr>` does, from files shaped like GitHub's own answers.
const GH = `#!/bin/bash
case "$*" in
  "pr merge"*) echo "$@" > "$DIR/merge"; exit ;;
  "pr view"*) file=view; [ -f "$DIR/merge" ] && file=merged ;;
  */files\\?*) file=files ;;
  *head_sha=*|*status=success*) file=runs ;;
  */jobs\\?*) file=jobs ;;
  */logs*) file=log ;;
esac
for arg in "$@"; do
  case "$arg" in --jq=*) exec jq -rc "\${arg#--jq=}" "$DIR/$file" ;; esac
done
cat "$DIR/$file"
`;

it('works as a command from any folder, with answers shaped like GitHub’s, and refuses without them', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bot-arena-merge-'));
  const put = (name: string, value: unknown) => {
    writeFileSync(join(dir, name), typeof value === 'string' ? value : JSON.stringify(value));
  };
  const command = () =>
    spawnSync(process.execPath, [join(dir, 'factory/merge.mjs'), '9', '--issue', '14'], {
      cwd: join(dir, 'scripts'),
      encoding: 'utf8',
      env: { ...process.env, DIR: dir, PATH: `${dir}:${process.env['PATH']}` },
    });
  try {
    const git = (...args: string[]) =>
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@localhost', ...args], {
        cwd: dir,
        stdio: 'ignore',
      });
    git('init', '-qb', 'main');
    for (const folder of ['factory', 'scripts']) {
      cpSync(join(root, folder), join(dir, folder), { recursive: true });
    }
    git('add', '.');
    git('commit', '-qm', 'first', '--no-gpg-sign');
    git('remote', 'add', 'origin', '.');
    writeFileSync(join(dir, 'gh'), GH, { mode: 0o755 });
    const view = { ...pullRequest, changedFiles: 2 };
    put('view', view);
    put('merged', { ...view, state: 'MERGED', mergeCommit: { oid: MERGED } });
    const run = {
      head_sha: HEAD,
      status: 'completed',
      conclusion: 'success',
      html_url: 'https://ci',
    };
    put('runs', { workflow_runs: [1, 2, 3].map((id) => ({ id, ...run })) });
    const step = { conclusion: 'success', started_at: '2026-12-23T07:00:00Z' };
    const steps = [
      { ...step, name: 'Run actions/checkout@v4', completed_at: '2026-12-23T07:00:00Z' },
      { ...step, name: 'Run pnpm check', completed_at: '2026-12-23T07:01:40Z' },
    ];
    put('jobs', { jobs: [{ id: 5, steps }] });
    put('log', inLog('$ vitest run', limitsLine(RECORDED['#14'].tests)));

    const renamed = { filename: 'docs/old.md', previous_filename: 'docs/factory.md' };
    put('files', [{ filename: 'a.ts' }, renamed]);
    const waits = command();
    expect(waits.stdout).toBe('merge: waits for the owner, it changes docs/factory.md\n');
    expect(waits.status).toBe(3);

    put('files', [{ filename: 'a.ts' }, { filename: 'b.ts' }]);
    const merged = command();
    expect(merged.stdout, merged.stderr).toBe(`merge: merged #9 as ${MERGED}\n`);
    expect(merged.status).toBe(0);
    expect(readFileSync(join(dir, 'merge'), 'utf8')).toBe(
      `pr merge 9 --squash --delete-branch --match-head-commit ${HEAD}\n`,
    );

    git('checkout', '-qb', 't/14-task');
    appendFileSync(join(dir, 'factory/owner-only.mjs'), '// Changed.\n');
    git('commit', '-qam', 'change the rules', '--no-gpg-sign');
    const changed = command();
    expect(changed.stdout).toContain("this checkout's merge script isn't main's");
    expect(changed.status).toBe(1);
    git('checkout', '-q', 'main');

    writeFileSync(join(dir, 'gh'), '#!/bin/bash\necho "HTTP 502" >&2\nexit 1\n');
    const broken = command();
    expect(broken.stdout).toBe('merge: refused: gh pr view failed: HTTP 502\n');
    expect(broken.status).toBe(1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
