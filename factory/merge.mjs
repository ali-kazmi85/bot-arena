// The factory's way to merge a task's PR. It refuses, saying why, unless the PR is open, belongs to
// this repo and closes the task; CI passed on its exact head commit; it changes nothing that waits
// for the owner (factory/owner-only.mjs); and `pnpm check` didn't get slow (factory/slow-check.mjs).
// It then squashes exactly that commit into `main` and deletes the branch.
//
//   node factory/merge.mjs <pr> --issue <n> [--check]     --check only says whether it would merge
//
// Run it from an up-to-date `main`, so that `main`'s rules decide and not the PR's: it refuses if
// its own code differs from `main`'s.
//
// A slow result is settled by a rerun that isn't slow (only the latest attempt counts), or by a
// line in the PR's description: `Slow CI accepted for <head commit>: <reason>`.
//
// Exit codes: 0 merged (or it would), 1 refused, 2 a usage error, 3 refused only because the PR
// waits for the owner.
import { ciRun, read, readGh, reason, runIfEntry, tools } from './helpers.mjs';
import { MERGE_CODE, isOwnerOnly } from './owner-only.mjs';
import { slowness } from './slow-check.mjs';

/** @typedef {import('./helpers.mjs').Tool} Tool */

const FIELDS =
  'state,isDraft,url,baseRefName,headRefOid,isCrossRepository,closingIssuesReferences,changedFiles,body,mergeCommit';
const NUMBER = /^[1-9][0-9]{0,9}$/;

/** @param {Tool} gh @param {string} pr */
const view = (gh, pr) => JSON.parse(readGh(gh, ['pr', 'view', pr, '--json', FIELDS]));

/**
 * Why this isn't an open PR of this repo for the task.
 * @param {any} pr
 * @param {string} issue
 */
function prProblems(pr, issue) {
  if (!/^[0-9a-f]{40}$/.test(pr.headRefOid)) throw new Error('GitHub gave no head commit');
  const task = String(pr.url).replace(/\/pull\/\d+$/, `/issues/${issue}`);
  /** @type {{ url: string }[]} */
  const closes = pr.closingIssuesReferences;
  const problems = [];
  if (pr.state !== 'OPEN') {
    const merged = pr.mergeCommit ? ` as ${pr.mergeCommit.oid} (go on after the merge)` : '';
    problems.push(`the PR isn't open but ${pr.state}${merged}`);
  }
  if (pr.isDraft !== false) problems.push('the PR is a draft');
  if (pr.isCrossRepository !== false) problems.push("the PR's branch isn't in this repo");
  if (pr.baseRefName !== 'main') problems.push(`the PR merges into ${pr.baseRefName}, not main`);
  if (!closes.some(({ url }) => url === task)) problems.push(`the PR doesn't close #${issue}`);
  return problems;
}

/**
 * The changed paths that wait for the owner, with both names of a renamed file.
 * @param {Tool} gh
 * @param {string} pr
 * @param {number} expected how many files the PR changes
 */
function ownerOnlyChanges(gh, pr, expected) {
  const files = read(
    gh,
    `pulls/${pr}/files?per_page=100`,
    '.[] | [.filename, .previous_filename // empty]',
    ['--paginate'],
  );
  // GitHub lists 3,000 files at most.
  if (files.length !== expected || expected === 0) {
    throw new Error(`GitHub lists ${files.length} of the PR's ${expected} changed files`);
  }
  return files.flat().filter(isOwnerOnly);
}

/**
 * Why CI's result for the head commit doesn't allow a merge.
 * @param {Tool} gh
 * @param {{ headRefOid: string, body: string }} pr
 * @param {(line: string) => void} say
 */
function ciProblems(gh, { headRefOid: head, body }, say) {
  const ci = ciRun(gh, head, 'pull_request');
  if (ci === undefined) return [`no CI run exists for the head commit ${head}`];
  if (ci.status !== 'completed') return [`CI on ${head} is still ${ci.status}: ${ci.url}`];
  if (ci.conclusion !== 'success') return [`CI on ${head} ended as ${ci.conclusion}: ${ci.url}`];
  const slow = slowness(gh, ci.id);
  if (slow.length === 0) return [];
  // One line for each commit that was slow, so older ones may come first.
  const accepted = [...body.matchAll(/^Slow CI accepted for ([0-9a-f]{7,40}): *(\S.*)$/gm)].find(
    ([, sha = '']) => head.startsWith(sha),
  );
  if (accepted) {
    say(`merge: slow, but accepted (${accepted[2]?.trim()}): ${slow.join('; ')}`);
    return [];
  }
  return [
    ...slow,
    `to settle a slow result, rerun it once (gh run rerun ${ci.id}), or add this line to the PR's ` +
      `description: "Slow CI accepted for ${head.slice(0, 12)}: <reason>"`,
  ];
}

/**
 * @param {string[]} args
 * @param {{ gh?: Tool, git?: Tool, say?: (line: string) => void }} [options]
 */
export function merge(args, options = {}) {
  const real = tools();
  const { gh = real.gh, git = real.git, say = console.log } = options;
  const [number = '', flag, issue = '', check, ...extra] = args;
  const valid = NUMBER.test(number) && flag === '--issue' && NUMBER.test(issue);
  if (!valid || (check !== undefined && check !== '--check') || extra.length > 0) {
    say(
      'merge: nothing was merged. Run it again as node factory/merge.mjs <pr> --issue <n> [--check]',
    );
    return 2;
  }
  /** @param {string[]} why */
  const refuse = (why) => {
    for (const line of why) say(`merge: refused: ${line}`);
    return 1;
  };
  try {
    git(['fetch', '--quiet', 'origin', 'main']);
    if (git(['diff', '--name-only', 'FETCH_HEAD', '--', ...MERGE_CODE]) !== '') {
      return refuse(["this checkout's merge script isn't main's: switch to main and pull first"]);
    }
    const pr = view(gh, number);
    const problems = prProblems(pr, issue);
    if (problems.length > 0) return refuse(problems);
    const waiting = ownerOnlyChanges(gh, number, pr.changedFiles);
    problems.push(...ciProblems(gh, pr, say));
    if (waiting.length > 0) say(`merge: waits for the owner, it changes ${waiting.join(', ')}`);
    if (problems.length > 0) return refuse(problems);
    if (waiting.length > 0) return 3;
    if (check) {
      say(`merge: #${number} can be merged at ${pr.headRefOid}`);
      return 0;
    }

    const now = view(gh, number);
    const changes = prProblems(now, issue);
    if (now.headRefOid !== pr.headRefOid) changes.push('a new commit was pushed meanwhile');
    if (changes.length > 0) return refuse(changes);
    return squash(gh, number, pr.headRefOid, say);
  } catch (error) {
    return refuse([reason(error)]);
  }
}

/**
 * Merges the commit `head`. Asks GitHub whether that worked, since `gh` also fails if it merged but
 * couldn't delete a branch.
 * @param {Tool} gh
 * @param {string} pr
 * @param {string} head
 * @param {(line: string) => void} say
 */
function squash(gh, pr, head, say) {
  let failure;
  try {
    gh(['pr', 'merge', pr, '--squash', '--delete-branch', '--match-head-commit', head]);
  } catch (error) {
    failure = reason(error);
  }
  let after;
  try {
    after = view(gh, pr);
  } catch (error) {
    say(`merge: can't tell whether #${pr} merged (gh pr view ${pr} --json state,mergeCommit): ${failure ?? reason(error)}`);
    return 1;
  }
  if (after.state !== 'MERGED' || !after.mergeCommit) {
    say(`merge: refused: #${pr} is ${after.state}, not merged: ${failure ?? 'gh gave no reason'}`);
    return 1;
  }
  if (failure !== undefined) say(`merge: merged, but cleaning up failed: ${failure}`);
  say(`merge: merged #${pr} as ${after.mergeCommit.oid}`);
  return 0;
}

await runIfEntry(import.meta.url, (args) => merge(args));
