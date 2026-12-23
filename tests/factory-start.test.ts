import { execFileSync, spawn, spawnSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { start } from '../factory/start.mjs';

const root = resolve(import.meta.dirname, '..');
const SKILL = '.claude/skills/next-task/SKILL.md';

let template: string;
let dir: string;
let checkout: string;
let lock: string;
let other: ChildProcess | undefined;

const git = (cwd: string, ...args: string[]) =>
  execFileSync(
    'git',
    ['-c', 'user.name=t', '-c', 'user.email=t@localhost', '-c', 'commit.gpgsign=false', ...args],
    { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  ).trim();

function commit(cwd: string, path: string, content: string) {
  mkdirSync(join(cwd, path, '..'), { recursive: true });
  writeFileSync(join(cwd, path), content);
  git(cwd, 'add', '.');
  git(cwd, 'commit', '-qm', 'change');
}

/** Commits to `main` on the remote, behind the checkout's back. */
function commitUpstream(path: string, content: string) {
  const elsewhere = join(dir, 'elsewhere');
  if (!existsSync(elsewhere)) git(dir, 'clone', '-q', 'remote.git', 'elsewhere');
  commit(elsewhere, path, content);
  git(elsewhere, 'push', '-q', 'origin', 'main');
}

/** Runs the start step as this process's session. */
function run(session = String(process.pid)) {
  const said: string[] = [];
  const code = start(['--session', session], { cwd: checkout, say: (line) => said.push(line) });
  return { code, out: said.join('\n') };
}

// One remote and its checkout, copied for each test: starting git is what takes the time.
beforeAll(() => {
  template = mkdtempSync(join(tmpdir(), 'bot-arena-start-'));
  const made = join(template, 'checkout');
  git(template, 'init', '-q', '--bare', '-b', 'main', 'remote.git');
  git(template, 'init', '-q', '-b', 'main', 'checkout');
  for (const folder of ['factory', 'scripts']) {
    cpSync(join(root, folder), join(made, folder), { recursive: true });
  }
  commit(made, SKILL, 'old');
  git(made, 'remote', 'add', 'origin', '../remote.git');
  git(made, 'push', '-q', '-u', 'origin', 'main');
});

afterAll(() => {
  rmSync(template, { recursive: true, force: true });
});

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'bot-arena-start-'));
  checkout = join(dir, 'checkout');
  lock = join(checkout, '.git/factory-run.lock');
  cpSync(template, dir, { recursive: true });
});

afterEach(() => {
  other?.kill('SIGKILL');
  other = undefined;
  rmSync(dir, { recursive: true, force: true });
});

it('takes the lock, switches to main, pulls, and says whether that changed the skill', () => {
  git(checkout, 'checkout', '-qb', 't/1-task');
  commitUpstream('README.md', 'other');

  const first = run();

  expect(first.code, first.out).toBe(0);
  expect(first.out).toContain('skill: unchanged');
  expect(git(checkout, 'branch', '--show-current')).toBe('main');
  expect(existsSync(join(checkout, 'README.md'))).toBe(true);
  expect(JSON.parse(readFileSync(lock, 'utf8'))).toMatchObject({ pid: process.pid });

  commitUpstream(SKILL, 'new');
  const second = run();

  expect(second.code, second.out).toBe(0);
  expect(second.out).toContain('skill: changed, read it again');
  expect(second.out).toContain(
    `start: ready, on main at ${git(join(dir, 'elsewhere'), 'rev-parse', 'HEAD')}`,
  );
});

it('refuses while another session holds the lock, and leaves its lock and the checkout alone', () => {
  git(checkout, 'checkout', '-qb', 't/1-task');
  other = spawn('sleep', ['60'], { stdio: 'ignore' });
  const pid = Number(other.pid);
  const started = execFileSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8' });
  const held = JSON.stringify({ pid, started: started.trim(), cwd: '/elsewhere' });
  writeFileSync(lock, held);

  const { code, out } = run();

  expect(code).toBe(1);
  expect(out).toContain("couldn't take the run lock");
  expect(out).toContain(`PID ${pid}`);
  expect(readFileSync(lock, 'utf8')).toBe(held);
  expect(out).not.toContain('run lock: not held');
  expect(git(checkout, 'branch', '--show-current')).toBe('t/1-task');
});

it.each([
  {
    problem: 'the checkout has a new file',
    step: 'check that the checkout is clean',
    cause: () => {
      writeFileSync(join(checkout, 'notes é.txt'), 'mine');
    },
  },
  {
    problem: 'main is in use in another worktree',
    step: 'switch to main',
    cause: () => {
      git(checkout, 'checkout', '-qb', 't/1-task');
      git(checkout, 'worktree', 'add', '-q', '../worktree', 'main');
    },
  },
  {
    problem: 'the remote can’t be reached',
    step: 'pull main',
    cause: () => {
      rmSync(join(dir, 'remote.git'), { recursive: true });
    },
  },
  {
    problem: 'main has gone its own way',
    step: 'pull main',
    cause: () => {
      commitUpstream('README.md', 'theirs');
      commit(checkout, 'README.md', 'ours');
    },
  },
])('names the step and gives the lock back when $problem', ({ step, cause }) => {
  cause();

  const { code, out } = run();

  expect(code).toBe(1);
  expect(out).toContain(`start: refused, couldn't ${step}`);
  expect(out).toContain('run lock: released');
  expect(existsSync(lock)).toBe(false);
});

it('leaves changes in the checkout as they are', () => {
  writeFileSync(join(checkout, SKILL), 'edited');

  const { out } = run();

  expect(out).toContain(` M ${SKILL}`);
  expect(readFileSync(join(checkout, SKILL), 'utf8')).toBe('edited');
});

it('works as a command from any folder of its checkout, and refuses other arguments before it touches anything', () => {
  const command = (...args: string[]) =>
    spawnSync(process.execPath, [join(checkout, 'factory/start.mjs'), ...args], {
      cwd: join(checkout, 'scripts'),
      encoding: 'utf8',
    });

  commitUpstream(SKILL, 'new');
  const started = command('--session', String(process.pid));
  expect(started.status, started.stdout).toBe(0);
  expect(started.stdout).toContain('skill: changed');
  rmSync(lock);
  const wrong = command();
  expect(wrong.status).toBe(2);
  expect(wrong.stdout).toContain('nothing was done. Run it again as');
  for (const args of [
    ['--session'],
    ['--session', '0'],
    ['--session', '1; id'],
    ['--session', '٣'],
    ['--session', '1', 'more'],
    ['--force', '1'],
  ]) {
    expect(start(args, { cwd: checkout, say: () => undefined }), args.join(' ')).toBe(2);
  }
  expect(existsSync(lock)).toBe(false);
});
