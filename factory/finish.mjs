// The end of a /next-task run that merged: waits for `main`'s CI on the merge commit, and gives the
// run lock back only if it passed. Otherwise it keeps the lock, so that the run can file the issue
// first. Takes up to 40 minutes: run it in the background. The last line says how it ended.
//
//   node factory/finish.mjs <merge commit> --session <pid>    ($PPID in Claude Code's Bash tool)
//
// Exit codes: 0 CI passed and the lock is given back, 1 CI failed or can't be read (the lock is
// kept), 2 a usage error, 3 CI passed but the lock couldn't be given back.
import { ciRun, reason, runIfEntry, tools } from './helpers.mjs';

/** @typedef {import('./helpers.mjs').Tool} Tool */

const POLL_MS = 30_000;
/** CI's own limit is 30 minutes. The rest is for a queue. */
const LIMIT_MS = 40 * 60_000;
/** A run normally exists seconds after the merge. */
const APPEAR_MS = 5 * 60_000;
/** One dropped connection isn't an answer, but this many reads failing in a row is. */
const MAX_FAILED_READS = 3;

/** @typedef {{ sleep: (ms: number) => Promise<unknown>, now: () => number }} Clock */

/** @type {Clock} */
const realClock = { sleep: (ms) => new Promise((done) => setTimeout(done, ms)), now: Date.now };

/**
 * Waits for CI on `sha`. Returns why it hasn't passed, or undefined if it has.
 * @param {Tool} gh
 * @param {string} sha
 * @param {Clock} clock
 */
async function ciProblem(gh, sha, { sleep, now }) {
  const started = now();
  let failedReads = 0;
  for (;;) {
    let state = 'no CI run exists';
    try {
      const ci = ciRun(gh, sha, 'push');
      failedReads = 0;
      if (ci?.status === 'completed') {
        return ci.conclusion === 'success' ? undefined : `CI ended as ${ci.conclusion}: ${ci.url}`;
      }
      if (ci) state = `CI is still ${ci.status}: ${ci.url}`;
      else if (now() - started >= APPEAR_MS) return state;
    } catch (error) {
      state = `CI can't be read: ${reason(error)}`;
      if (++failedReads === MAX_FAILED_READS) return state;
    }
    if (now() - started >= LIMIT_MS) return `${state} (gave up after ${LIMIT_MS / 60_000} minutes)`;
    await sleep(POLL_MS);
  }
}

/**
 * @param {string[]} args
 * @param {{ gh?: Tool, lock?: Tool, clock?: Clock, say?: (line: string) => void }} [options]
 */
export async function finish(args, options = {}) {
  const real = tools();
  const { gh = real.gh, lock = real.lock, clock = realClock, say = console.log } = options;
  const [sha = '', flag, session = '', ...extra] = args;
  const valid = /^[0-9a-f]{40}$/.test(sha) && /^[1-9][0-9]{0,9}$/.test(session);
  if (!valid || flag !== '--session' || extra.length > 0) {
    say(
      'finish: nothing was checked, and the run lock is still held. Run it again as ' +
        'node factory/finish.mjs <merge commit, all 40 characters> --session <pid>',
    );
    return 2;
  }
  const release = `node scripts/run-lock.mjs release --session ${session}`;
  const problem = await ciProblem(gh, sha, clock);
  if (problem !== undefined) {
    say(
      `finish: main isn't known to be good at ${sha}: ${problem}. The run lock is kept: file the ` +
        `issue first, then give it back (${release}) and end the loop`,
    );
    return 1;
  }
  try {
    say(`finish: CI passed on ${sha}. ${lock(['release', '--session', session])}`);
    return 0;
  } catch (error) {
    say(`finish: CI passed on ${sha}, but the run lock is still held: ${reason(error)}. ` +
        `Try ${release} once more, report it if that fails, and end the loop`);
    return 3;
  }
}

await runIfEntry(import.meta.url, (args) => finish(args));
