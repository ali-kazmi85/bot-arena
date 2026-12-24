import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { finish } from '../factory/finish.mjs';

const root = resolve(import.meta.dirname, '..');
const SHA = 'a'.repeat(40);
const RELEASE = 'node scripts/run-lock.mjs release --session 42';
const RELEASED = 'run lock: released';

type Read = string | Error;

const ciRun = (status: string, conclusion: string | null = null, more = {}): string =>
  JSON.stringify({ id: 7, sha: SHA, status, conclusion, url: 'https://ci/7', ...more });
const PASSED = ciRun('completed', 'success');

/** Finishes with GitHub answering `reads` in turn, then the last one for ever, on a fake clock. */
async function run(reads: Read[], release = () => RELEASED) {
  let time = 0;
  const calls: string[][] = [];
  const released: string[][] = [];
  const said: string[] = [];
  const code = await finish([SHA, '--session', '42'], {
    gh: (args) => {
      calls.push(args);
      const read = reads[Math.min(calls.length, reads.length) - 1] ?? '';
      if (read instanceof Error) throw read;
      return read;
    },
    lock: (args) => {
      released.push(args);
      return release();
    },
    clock: {
      now: () => time,
      sleep: (ms) => {
        time += ms;
        return Promise.resolve();
      },
    },
    say: (line) => said.push(line),
  });
  return { code, calls, released, last: said.at(-1) ?? '', minutes: time / 60_000 };
}

it('waits until CI passed on the commit, then gives the lock back', async () => {
  const { code, calls, released, last, minutes } = await run([
    '',
    ciRun('queued'),
    new Error('connection reset'),
    new Error('connection reset'),
    ciRun('in_progress'),
    PASSED,
  ]);

  expect(code).toBe(0);
  expect(last).toBe(`finish: CI passed on ${SHA}. ${RELEASED}`);
  expect(released).toEqual([['release', '--session', '42']]);
  expect(minutes).toBe(2);
  expect(calls).toHaveLength(6);
  expect(calls[0]?.slice(0, 4)).toEqual([
    'api',
    '--method',
    'GET',
    `repos/{owner}/{repo}/actions/workflows/ci.yml/runs?head_sha=${SHA}&event=push&branch=main&per_page=100`,
  ]);
});

const down = new Error('GitHub is down');
it('puts up with dropped connections, as long as some reads work', async () => {
  const { code } = await run([
    ...Array<Error>(4).fill(down),
    ciRun('queued'),
    ...Array<Error>(4).fill(down),
    PASSED,
  ]);

  expect(code).toBe(0);
});

it.each<[string, Read[], string, number]>([
  ['failed', [ciRun('completed', 'failure')], 'CI ended as failure: https://ci/7', 0],
  ['was cancelled', [ciRun('completed', 'cancelled')], 'CI ended as cancelled', 0],
  ['has no conclusion', [ciRun('completed')], 'CI ended as null', 0],
  ['never appears', [''], 'no CI run exists', 5],
  ['is another commit’s', [ciRun('completed', 'success', { sha: 'b'.repeat(40) })], 'no CI run', 5],
  ['never ends', [ciRun('in_progress')], 'still in_progress: https://ci/7 (gave up after 40', 40],
  ['can’t be read', [down], "CI can't be read: GitHub is down", 1],
  ['can’t be read any more', [ciRun('queued'), down], "CI can't be read: GitHub is down", 1.5],
  ['is unreadable text', ['<html>'], "CI can't be read", 1],
  [
    'failed in a newer run',
    [`${PASSED}\n${ciRun('completed', 'failure', { id: 8 })}`],
    'CI ended as failure',
    0,
  ],
])('keeps the lock and says why when the run %s', async (_, reads, why, after) => {
  const { code, released, last, minutes } = await run(reads);

  expect(code).toBe(1);
  expect(released).toEqual([]);
  expect(last).toContain('The run lock is kept: file the issue first, then give it back');
  expect(last).toContain(RELEASE);
  expect(last).toContain(why);
  expect(minutes).toBe(after);
});

it('tells a lock that can’t be given back from a red main', async () => {
  const { code, last } = await run([PASSED], () => {
    throw new Error('disk full');
  });

  expect(code).toBe(3);
  expect(last).toContain('CI passed');
  expect(last).toContain(`still held: disk full. Try ${RELEASE} once more`);
  expect(last).toContain('end the loop');
});

it.each([
  { args: [] },
  { args: [SHA] },
  { args: ['main', '--session', '42'] },
  { args: [SHA.slice(1), '--session', '42'] },
  { args: [`${SHA}&x=1`, '--session', '42'] },
  { args: [SHA, '--session', '-1'] },
  { args: [SHA, '--session', '42', 'more'] },
  { args: [SHA, '--force', '42'] },
])('refuses the arguments $args', async ({ args }) => {
  const never = () => {
    throw new Error('called');
  };

  const said: string[] = [];

  expect(await finish(args, { gh: never, lock: never, say: (line) => said.push(line) })).toBe(2);
  expect(said.join()).toContain('the run lock is still held. Run it again as');
});

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'bot-arena-finish-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

it('as a command from any folder, keeps this session’s real lock if CI failed, and removes it if it passed', () => {
  spawnSync('git', ['init', '-q'], { cwd: dir });
  for (const folder of ['factory', 'scripts']) {
    cpSync(join(root, folder), join(dir, folder), { recursive: true });
  }
  const lock = join(dir, '.git/factory-run.lock');
  const session = ['--session', String(process.pid)];
  const command = (script: string, ...args: string[]) =>
    spawnSync(process.execPath, [join(dir, script), ...args], {
      cwd: join(dir, 'scripts'),
      encoding: 'utf8',
      env: { ...process.env, PATH: `${dir}:${process.env['PATH']}` },
    });
  const withCi = (conclusion: string) => {
    const gh = `#!/bin/bash\necho '${ciRun('completed', conclusion)}'\n`;
    writeFileSync(join(dir, 'gh'), gh, { mode: 0o755 });
    return command('factory/finish.mjs', SHA, ...session);
  };
  expect(command('scripts/run-lock.mjs', 'take', ...session).status).toBe(0);

  expect(withCi('failure').status).toBe(1);
  expect(existsSync(lock)).toBe(true);

  const passed = withCi('success');
  expect(passed.status, passed.stderr).toBe(0);
  expect(passed.stdout).toContain(RELEASED);
  expect(existsSync(lock)).toBe(false);
});
