// Whether `pnpm check` got slow in a PR's CI run: much slower than recently on `main`, or with a test
// close to its own time limit. Either one means that the next run may time out, as after #13.
import { ghArgs } from '../scripts/gh-read.mjs';
import { read, readGh } from './helpers.mjs';
import { PREFIX } from './test-limits.mjs';

/** @typedef {import('./helpers.mjs').Tool} Tool */

const STEP = 'Run pnpm check';
/**
 * Up to here, the time is compared with the median of the last runs on `main`. The same code has
 * taken up to 1.44 times as long from one run to the next (133 and 191 s). #13's PR took 1.89 times the
 * median (246 s, against 130 s) and broke `main`. Good PRs have mostly stayed under 1.2 times since
 * the suite grew up, but #4's took 1.62 times (191 s): now and then a good one is refused, and a
 * rerun or a stated reason settles it.
 */
const MAX_RATIO = 1.5;
const RUNS = 5;
const MIN_RUNS = 3;
/**
 * The share of its limit a test may use. Good runs have used at most 0.42. In #13's, one test
 * used 0.93 and then timed out on `main`. At 0.6, a runner 1.44 times slower still leaves some room.
 */
const MAX_SHARE = 0.6;

/**
 * How long the step took in a run, in seconds, and in which job, or undefined if it didn't pass there.
 * @param {Tool} gh
 * @param {number} run
 * @returns {{ job: number, seconds: number } | undefined}
 */
function checkTime(gh, run) {
  const [step] = read(
    gh,
    `actions/runs/${run}/jobs?per_page=100`,
    `.jobs[] | .id as $job | .steps[] | select(.name == "${STEP}" and .conclusion == "success") | {job: $job, from: .started_at, to: .completed_at}`,
  );
  if (step === undefined) return undefined;
  const seconds = (Date.parse(step.to) - Date.parse(step.from)) / 1000;
  if (!(seconds > 0)) throw new Error(`CI run ${run} has no usable time for "${STEP}"`);
  return { job: step.job, seconds };
}

/**
 * The tests closest to their limits, from the line factory/test-limits.mjs prints.
 * @param {string} log
 * @returns {import('./test-limits.mjs').TestTime[]}
 */
export function testTimes(log) {
  const lines = log.split(/\r?\n/).flatMap((line) => {
    const [, text] = /^\S+Z (.*)$/.exec(line) ?? [];
    return text?.startsWith(PREFIX) ? [text.slice(PREFIX.length)] : [];
  });
  const times = lines.flatMap((line) => JSON.parse(line));
  const valid = times.every(
    (time) => typeof time?.test === 'string' && time.ms >= 0 && time.limitMs > 0,
  );
  if (times.length === 0 || !valid) {
    throw new Error(
      "the CI log doesn't show how close the tests came to their time limits: if the branch is " +
        'behind main, merge main into it and push',
    );
  }
  return times;
}

/**
 * What was slow in CI run `run`. Throws if the times can't be read.
 * @param {Tool} gh
 * @param {number} run
 * @returns {string[]}
 */
export function slowness(gh, run) {
  const check = checkTime(gh, run);
  if (check === undefined) throw new Error(`CI run ${run} has no passed step "${STEP}"`);
  const recent = read(
    gh,
    `actions/workflows/ci.yml/runs?branch=main&event=push&status=success&per_page=${RUNS}`,
    '.workflow_runs[].id',
  );
  const before = recent.flatMap((id) => checkTime(gh, id)?.seconds ?? []);
  if (before.length < MIN_RUNS) throw new Error(`fewer than ${MIN_RUNS} runs on main to compare with`);
  const median = /** @type {number} */ (
    [...before].sort((a, b) => a - b)[Math.floor(before.length / 2)]
  );

  const log = ghArgs([`repos/{owner}/{repo}/actions/jobs/${check.job}/logs`]);
  if (!log.ok) throw new Error(log.error);
  const slow = testTimes(readGh(gh, log.args))
    .filter(({ ms, limitMs }) => ms > MAX_SHARE * limitMs)
    .map(({ test, ms, limitMs }) => `"${test}" took ${ms} of its ${limitMs} ms`);
  if (check.seconds > MAX_RATIO * median) {
    slow.unshift(
      `pnpm check took ${check.seconds} s, over ${MAX_RATIO} times the median on main ` +
        `(${median} s; last runs ${before.join(', ')} s)`,
    );
  }
  return slow;
}
