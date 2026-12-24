// What factory/start.mjs, merge.mjs and finish.mjs share. Whatever can't be read throws, so that
// each of them stops instead of carrying on.
import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ghArgs } from '../scripts/gh-read.mjs';

/** @typedef {(args: string[]) => string} Tool Runs a command and returns what it printed. */
/** @typedef {{ id: number, sha: string, status: string, conclusion: string | null, url: string }} CiRun */

/** The checkout these scripts are in. They work on it from whatever folder they are started in. */
const ROOT = join(import.meta.dirname, '..');
const RUN_LOCK = join(import.meta.dirname, '../scripts/run-lock.mjs');
const TIMEOUT_MS = 120_000;

/**
 * Runs `command` in `cwd`. Throws, with the end of what it printed, unless it exits 0 in time.
 * @param {string} command
 * @param {string[]} args
 * @param {string} cwd
 */
function run(command, args, cwd) {
  const { status, signal, error, stdout, stderr } = spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    timeout: TIMEOUT_MS,
    maxBuffer: 256 * 1024 * 1024,
  });
  if (!error && status === 0) return stdout;
  const why = error?.message ?? (stderr.trim().slice(-500) || (signal ?? `exit ${status}`));
  throw new Error(`${command} ${args.slice(0, 2).join(' ')} failed: ${why}`);
}

/** The real tools, run in `cwd`. @param {string} [cwd] */
export const tools = (cwd = ROOT) => ({
  git: /** @type {Tool} */ ((args) => run('git', args, cwd)),
  gh: /** @type {Tool} */ ((args) => run('gh', args, cwd)),
  lock: /** @type {Tool} */ ((args) => run(process.execPath, [RUN_LOCK, ...args], cwd).trim()),
});

/**
 * Runs a `gh` command that only reads, and once more if it fails: connections do drop.
 * @param {Tool} gh
 * @param {string[]} args
 */
export function readGh(gh, args) {
  try {
    return gh(args);
  } catch {
    return gh(args);
  }
}

/**
 * Reads `path` of this repo from GitHub's REST API, only ever with GET: the values `jq` prints.
 * @param {Tool} gh
 * @param {string} path below repos/{owner}/{repo}/
 * @param {string} jq must print one JSON value per line
 * @param {string[]} [flags] `--paginate` for every page, not just the first
 * @returns {any[]}
 */
export function read(gh, path, jq, flags = []) {
  const call = ghArgs([`repos/{owner}/{repo}/${path}`, '--jq', jq, ...flags]);
  if (!call.ok) throw new Error(call.error);
  return readGh(gh, call.args)
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

/**
 * The newest CI run for exactly the commit `sha`, or undefined if there is none.
 * @param {Tool} gh
 * @param {string} sha
 * @param {'pull_request' | 'push'} event a push counts only on `main`
 * @returns {CiRun | undefined}
 */
export function ciRun(gh, sha, event) {
  const branch = event === 'push' ? '&branch=main' : '';
  return read(
    gh,
    `actions/workflows/ci.yml/runs?head_sha=${sha}&event=${event}${branch}&per_page=100`,
    '.workflow_runs[] | {id, sha: .head_sha, status, conclusion, url: .html_url}',
  )
    .filter((found) => found.sha === sha)
    .sort((a, b) => b.id - a.id)[0];
}

/** @param {unknown} error */
export const reason = (error) => (error instanceof Error ? error.message : String(error));

/**
 * Runs `main` if the file at `url` is the one node was started with, and exits with its code.
 * @param {string} url
 * @param {(args: string[]) => number | Promise<number>} main
 */
export async function runIfEntry(url, main) {
  const entry = process.argv[1];
  if (entry === undefined || realpathSync(entry) !== realpathSync(fileURLToPath(url))) return;
  process.exitCode = await main(process.argv.slice(2));
}
