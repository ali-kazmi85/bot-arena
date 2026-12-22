// Files one triage issue listing the decisions of a run whose PR merges on its own, unless
// that run already has one, open or closed. The script writes the title from the body's
// `From #<n>.` line, so a second run for the same task finds the first one's issue. The
// coordinator writes the body to a file with its Write tool, so no shell ever reads it:
// quotes, backslashes, backticks, `$(...)` and unicode reach GitHub unchanged, and nothing
// in them runs.
//
//   node factory/decision-issue.mjs [--area <name>] --file <absolute path>
//
// The file: each decision (title, options, trade-off, default shipped, cost to change), then
// a last line `From #<n>.`, where <n> is the task's issue. `--area` takes the bare name:
// `contracts` for the label `area:contracts`.
// Prints one JSON object: `{"action":"existing"|"filed","number":<k>,"title":...}`. An
// existing issue isn't changed, so the coordinator checks that it lists every decision.
// Anything it can't be sure of (gh failing, output it can't read, a list that may be
// truncated) exits 2 without filing, with the reason on stderr.
import { execFileSync } from 'node:child_process';
import { closeSync, constants, fstatSync, openSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const USAGE = 'usage: decision-issue.mjs [--area <name>] --file <absolute path>';
/** GitHub's limit on an issue body, in characters. */
export const BODY_MAX = 65536;
/** The largest file read, in bytes: a full body at 4 UTF-8 bytes a character. */
export const FILE_MAX = 4 * BODY_MAX;
/** Issues listed when checking for the title; a list this long may be truncated. */
export const LIST_LIMIT = 5000;
const AREA = /^[a-z0-9][a-z0-9-]{0,39}$/;
const FROM = /^From #([1-9][0-9]*)\.$/;
// A plain absolute path: nothing a shell would expand or split, and no `..` segment.
const PATH = /^\/[A-Za-z0-9._/-]{1,1023}$/;

/**
 * @typedef {{ status: number | null, stdout: string, stderr: string }} GhResult
 * @typedef {(args: string[], input?: string) => GhResult} Gh
 * @typedef {{ action: 'existing' | 'filed', number: number, title: string }} Outcome
 */

/**
 * Checks the file's text, and titles it after the task it names.
 * @param {string} text
 * @returns {{ title: string, body: string }}
 */
export function parseInput(text) {
  const body = text.replace(/\r\n/g, '\n').trim();
  const last = body.split('\n').at(-1) ?? '';
  // The line that shows the body is whole, not cut short or left unfinished.
  const task = FROM.exec(last)?.[1];
  if (task === undefined) throw new Error('the file must end with a "From #<n>." line');
  if (body === last) throw new Error('the file lists no decisions');
  if (body.length > BODY_MAX) throw new Error(`the body is over ${BODY_MAX} characters`);
  return { title: `Decision: Defaults shipped for #${task}`, body };
}

/**
 * The issue to use instead of filing: the lowest-numbered with this title. Throws on a list
 * it can't trust.
 * @param {unknown} list parsed `gh issue list --json number,title`
 * @param {string} title
 * @returns {{ number: number, title: string } | undefined}
 */
export function findExisting(list, title) {
  if (!Array.isArray(list)) throw new Error('gh issue list did not print a JSON array');
  if (list.length >= LIST_LIMIT) {
    throw new Error(`gh issue list returned ${list.length} issues, so it may be truncated`);
  }
  const issues = list.map((item) => {
    const { number, title: t } = /** @type {{ number?: unknown, title?: unknown }} */ (item ?? {});
    if (!Number.isInteger(number) || typeof t !== 'string') {
      throw new Error(`gh issue list printed an entry without a number and title: ${JSON.stringify(item)}`);
    }
    return { number: /** @type {number} */ (number), title: t };
  });
  issues.sort((a, b) => a.number - b.number);
  return issues.find((i) => i.title === title);
}

/**
 * Finds the task's decision issue, or files it.
 * @param {{ input: string, area?: string | undefined, gh: Gh }} options
 * @returns {Outcome}
 */
export function decisionIssue({ input, area, gh }) {
  if (area !== undefined && !AREA.test(area)) {
    throw new Error(`--area takes the bare name, such as contracts for area:contracts: ${JSON.stringify(area)}`);
  }
  const { title, body } = parseInput(input);
  const listed = gh(['issue', 'list', '--state', 'all', '--limit', String(LIST_LIMIT), '--json', 'number,title']);
  if (listed.status !== 0) throw new Error(`gh issue list failed: ${listed.stderr.trim()}`);
  /** @type {unknown} */
  let list;
  try {
    list = JSON.parse(listed.stdout);
  } catch {
    throw new Error('gh issue list printed output that is not JSON');
  }
  const existing = findExisting(list, title);
  if (existing) return { action: 'existing', number: existing.number, title };
  const labels = ['factory', 'factory:triage', ...(area ? [`area:${area}`] : [])].join(',');
  const made = gh(['issue', 'create', '--label', labels, '--title', title, '--body-file', '-'], body);
  if (made.status !== 0) throw new Error(`gh issue create failed: ${made.stderr.trim()}`);
  const number = /\/issues\/([1-9][0-9]*)\s*$/.exec(made.stdout)?.[1];
  if (number === undefined) {
    // It may have been filed: a rerun finds it by title instead of filing it again.
    throw new Error(`gh issue create printed no issue URL: ${made.stdout.trim()}`);
  }
  return { action: 'filed', number: Number(number), title };
}

/**
 * Reads the decision file: a plain absolute path to a regular file (a symlink is refused,
 * so the path names the file the coordinator wrote), at most FILE_MAX bytes of UTF-8.
 * @param {string} path
 */
export function readDecisionFile(path) {
  if (!PATH.test(path) || path.split('/').includes('..')) {
    throw new Error(`--file must be a plain absolute path (letters, digits, . _ - /, no ..): ${JSON.stringify(path)}`);
  }
  let fd;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch (error) {
    const code = /** @type {{ code?: string }} */ (error).code;
    const reason = code === 'ELOOP' ? `--file is a symlink: ${path}` : `can't open --file ${path}: ${code}`;
    throw new Error(reason, { cause: error });
  }
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile()) throw new Error(`--file is not a regular file: ${path}`);
    if (stat.size > FILE_MAX) throw new Error(`--file is over ${FILE_MAX} bytes: ${path}`);
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(fd));
    } catch {
      throw new Error(`--file is not UTF-8 text: ${path}`);
    }
  } finally {
    closeSync(fd);
  }
}

/** @type {Gh} */
function runGh(args, input) {
  try {
    const stdout = execFileSync('gh', args, {
      input: input ?? '',
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
      maxBuffer: 64 * 1024 * 1024,
    });
    return { status: 0, stdout, stderr: '' };
  } catch (error) {
    const e = /** @type {{ status?: number | null, stdout?: string, stderr?: string, message?: string }} */ (error);
    return { status: e.status ?? 1, stdout: e.stdout ?? '', stderr: e.stderr || e.message || '' };
  }
}

/**
 * `--file <path>`, and `--area <name>` if given, each once, in either order.
 * @param {string[]} argv
 * @returns {{ file: string, area?: string }}
 */
export function parseArgs(argv) {
  /** @type {Record<string, string>} */
  const opts = {};
  for (let i = 0; i < argv.length; i += 2) {
    const [name = '', value] = [argv[i], argv[i + 1]];
    if (!['--file', '--area'].includes(name) || value === undefined || name in opts) {
      throw new Error(USAGE);
    }
    opts[name] = value;
  }
  const file = opts['--file'];
  if (file === undefined) throw new Error(USAGE);
  const area = opts['--area'];
  return area === undefined ? { file } : { file, area };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const { file, area } = parseArgs(process.argv.slice(2));
    const input = readDecisionFile(file);
    console.log(JSON.stringify(decisionIssue({ input, area, gh: runGh })));
  } catch (error) {
    console.error(`decision-issue: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(2);
  }
}
