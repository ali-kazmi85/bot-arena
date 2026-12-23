// The start of a /next-task run: takes the run lock, checks that the checkout is clean, switches
// to `main`, pulls, and says whether that changed the skill. If a step fails it names the step
// and gives the lock back. A lock another session holds is left alone.
//
//   node factory/start.mjs --session <pid>      ($PPID in Claude Code's Bash tool)
//
// Exit codes: 0 ready, 1 refused, 2 a usage error.
import { reason, runIfEntry, tools } from './helpers.mjs';

const SKILL = '.claude/skills/next-task/SKILL.md';

/**
 * @param {string[]} args
 * @param {{ cwd?: string, say?: (line: string) => void }} [options]
 */
export function start(args, { cwd, say = console.log } = {}) {
  const [flag, session = '', ...extra] = args;
  if (flag !== '--session' || !/^[1-9][0-9]{0,9}$/.test(session) || extra.length > 0) {
    say('start: nothing was done. Run it again as node factory/start.mjs --session <pid>');
    return 2;
  }
  const { git, lock } = tools(cwd);
  let step = 'take the run lock';
  let locked = false;
  try {
    say(lock(['take', '--session', session]));
    locked = true;
    step = 'check that the checkout is clean';
    const dirt = git(['status', '--porcelain']).trimEnd();
    if (dirt !== '') throw new Error(`it has changes, which are left as they are:\n${dirt}`);
    const before = git(['rev-parse', 'HEAD']).trim();
    step = 'switch to main';
    git(['checkout', '--quiet', 'main']);
    step = 'pull main';
    git(['pull', '--quiet', '--ff-only']);
    step = 'compare the skill';
    const changed = git(['diff', '--name-only', before, 'HEAD', '--', SKILL]) !== '';
    say(`skill: ${changed ? 'changed, read it again' : 'unchanged'}`);
    say(`start: ready, on main at ${git(['rev-parse', 'HEAD']).trim()}`);
    return 0;
  } catch (error) {
    say(`start: refused, couldn't ${step}: ${reason(error)}`);
    if (locked) {
      try {
        say(lock(['release', '--session', session]));
      } catch (releaseError) {
        say(`start: the run lock is still held: ${reason(releaseError)}`);
      }
    }
    return 1;
  }
}

await runIfEntry(import.meta.url, (args) => start(args));
