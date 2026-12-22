import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { randomFrom } from '../packages/contracts/test/helpers.ts';

const script = resolve(import.meta.dirname, '../factory/decision-issue.mjs');
const TITLE = 'Decision: Defaults shipped for #12';
const BODY_MAX = 65_536;

interface Issue {
  number: number;
  title: string;
  labels?: string;
  body?: string;
}

// Stands in for GitHub: keeps the issues in a file, or answers with `LIST` or `CREATE` if set.
const stub = `#!${process.execPath}
const { readFileSync, writeFileSync } = require('node:fs');
const db = __dirname + '/issues.json';
const args = process.argv.slice(2);
const issues = JSON.parse(readFileSync(db, 'utf8'));
const command = args.slice(0, 2).join(' ');
const canned = { 'issue list': process.env.LIST, 'issue create': process.env.CREATE }[command];
if (canned === 'fail') {
  console.error('gh is down');
  process.exit(1);
}
const option = (name) => args[args.indexOf(name) + 1];
if (command === 'issue list') {
  if (option('--state') !== 'all') throw new Error('closed issues must be listed too');
  console.log(canned ?? JSON.stringify(issues));
} else if (command === 'issue create') {
  const number = Math.max(0, ...issues.map((issue) => issue.number)) + 1;
  const body = readFileSync(0, 'utf8');
  issues.push({ number, title: option('--title'), labels: option('--label'), body });
  writeFileSync(db, JSON.stringify(issues));
  console.log(canned ?? 'https://github.com/o/r/issues/' + number);
} else throw new Error('unexpected: ' + command);
`;

let dir: string;
let bin: string;
let file: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'bot-arena-decision-'));
  bin = join(dir, 'bin');
  file = join(dir, 'decisions.md');
  mkdirSync(bin);
  writeFileSync(join(bin, 'package.json'), '{"type":"commonjs"}');
  writeFileSync(join(bin, 'gh'), stub);
  chmodSync(join(bin, 'gh'), 0o755);
  setIssues([]);
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function setIssues(issues: Issue[]) {
  writeFileSync(join(bin, 'issues.json'), JSON.stringify(issues));
}

function issues(): Issue[] {
  return JSON.parse(readFileSync(join(bin, 'issues.json'), 'utf8')) as Issue[];
}

/** Runs the script. The stub is the only program on its PATH, so it can't reach the real `gh`. */
function run(args: string[], env: Record<string, string> = {}) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [script, ...args], {
    encoding: 'utf8',
    env: { PATH: bin, ...env },
  });
  return { status, stderr, printed: stdout === '' ? undefined : (JSON.parse(stdout) as unknown) };
}

function runWith(content: string | Uint8Array, env?: Record<string, string>) {
  writeFileSync(file, content);
  return run(['--file', file], env);
}

/** Expects the run to have been refused for `reason`, without filing anything. */
function expectRefused(result: ReturnType<typeof run>, reason: string) {
  expect(result.stderr).toContain(reason);
  expect(result.status).toBe(2);
  expect(result.printed).toBeUndefined();
  expect(issues()).toEqual([]);
}

const two = '1. Turn timer: 30 s.\n2. Draws: no rating change.\n\nFrom #12.';

describe('one issue for all of a task’s decisions', () => {
  it('files them together, titled after the task', () => {
    expect(runWith(two).printed).toEqual({ action: 'filed', number: 1, title: TITLE });
    expect(issues()).toEqual([
      { number: 1, title: TITLE, labels: 'factory,factory:triage', body: two },
    ]);
  });

  it('files nothing on a second run, even if the decisions changed', () => {
    runWith(two);
    expect(runWith(`3. A new one.\n${two}`).printed).toEqual({
      action: 'existing',
      number: 1,
      title: TITLE,
    });
    expect(issues()).toHaveLength(1);
  });

  it('files one for another task', () => {
    setIssues([
      { number: 5, title: 'Decision: Defaults shipped for #1' },
      { number: 6, title: 'Decision: Defaults shipped for #123' },
      { number: 7, title: `About ${TITLE}` },
    ]);
    expect(runWith(two).printed).toEqual({ action: 'filed', number: 8, title: TITLE });
  });

  it('uses the lowest-numbered match', () => {
    setIssues([
      { number: 9, title: TITLE },
      { number: 4, title: TITLE },
    ]);
    expect(runWith(two).printed).toMatchObject({ action: 'existing', number: 4 });
  });

  it('finds an issue on a rerun after GitHub’s answer was unreadable', () => {
    expect(runWith(two, { CREATE: 'ok' })).toMatchObject({ status: 2 });
    expect(runWith(two).printed).toMatchObject({ action: 'existing', number: 1 });
  });
});

describe('the file’s text', () => {
  const pieces = [
    ...['"', "'", '\\', '`id`', '$(touch pwned)', '${HOME}', ';', '|', '&&', '<b>', '%s', '\0'],
    ...['\n', '\r\n', '\n\n', '\t', ' ', '# ', '- [ ] ', '```\n', '---\n', '--title x'],
    ...['é', 'e\u0301', '日本', '🤖', '\u200b', '\u2028', 'From #9.', 'From #9.\n', 'Decision: '],
  ];

  it.each(Array.from({ length: 25 }, (_, seed) => seed))('is filed unchanged (seed %i)', (seed) => {
    const random = randomFrom(seed);
    const text = Array.from({ length: 1 + random(40) }, () => pieces[random(pieces.length)]);
    const body = `Start ${text.join('')}\nFrom #12.`;
    expect(runWith(body).printed).toMatchObject({ action: 'filed', title: TITLE });
    expect(issues()[0]?.body).toBe(body.replaceAll('\r\n', '\n'));
    expect(existsSync('pwned')).toBe(false);
    expect(runWith(body).printed).toMatchObject({ action: 'existing', number: 1 });
  });

  it.each([
    ['', 'must end with'],
    [' \n\t\n', 'must end with'],
    ['Turn timer: 30 s.', 'must end with'],
    ['From #12.\nTurn timer: 30 s.', 'must end with'],
    ...[
      'From #12',
      'from #12.',
      'From #0.',
      'From #012.',
      'From #-1.',
      'From #1.5.',
      'From #.',
    ].map((last) => [`Timer.\n${last}`, 'must end with']),
    ...['From #１２.', 'From #12. ok', '- From #12.', ' From #12.', 'From #12; ls.'].map((last) => [
      `Timer.\n${last}`,
      'must end with',
    ]),
    ['From #12.', 'lists no decisions'],
    ['\n \nFrom #12.\n', 'lists no decisions'],
  ])('is refused: %j', (text, reason) => {
    expectRefused(runWith(text), reason);
  });

  it('may fill a GitHub issue but not exceed it', () => {
    const end = '\nFrom #12.';
    expectRefused(runWith('x'.repeat(BODY_MAX - end.length + 1) + end), 'over 65536 characters');
    expectRefused(runWith('x'.repeat(4 * BODY_MAX + 1)), 'over 262144 bytes');
    expect(runWith('x'.repeat(BODY_MAX - end.length) + end).printed).toMatchObject({ number: 1 });
  });

  it('must be UTF-8', () => {
    expectRefused(runWith(Uint8Array.of(0xff, 0xfe, 0x41)), 'not UTF-8');
  });
});

describe('the arguments', () => {
  it('turn a bare area name into its label', () => {
    writeFileSync(file, two);
    expect(run(['--area', 'contracts', '--file', file]).status).toBe(0);
    expect(issues()[0]?.labels).toBe('factory,factory:triage,area:contracts');
  });

  it.each(['area:factory', '', ' ', 'Web', 'a,b', '-x', 'a b', '$(id)', 'é', 'x'.repeat(41)])(
    'refuse the area %j, and say what to give',
    (area) => {
      writeFileSync(file, two);
      expectRefused(
        run(['--file', file, '--area', area]),
        '--area takes the bare name, such as contracts for area:contracts',
      );
    },
  );

  it.each([
    [[]],
    [['--file']],
    [['--area', 'web']],
    [['FILE']],
    [['--file', 'FILE', '--area']],
    [['--file', 'FILE', '--file', 'FILE']],
    [['--file', 'FILE', '--title', 'x']],
    [['--file', 'FILE', 'extra']],
  ])('refuse %j with the usage', (args) => {
    writeFileSync(file, two);
    expectRefused(run(args.map((arg) => (arg === 'FILE' ? file : arg))), 'usage: ');
  });

  it.each([
    ['decisions.md', 'plain absolute path'],
    ['DIR/../decisions.md', 'plain absolute path'],
    ['DIR/$(id).md', 'plain absolute path'],
    ['DIR/a b.md', 'plain absolute path'],
    ['DIR/é.md', 'plain absolute path'],
    ['DIR/missing.md', 'ENOENT'],
    ['DIR/bin', 'not a regular file'],
    ['DIR/link.md', 'symlink'],
  ])('refuse the path %j', (path, reason) => {
    writeFileSync(file, two);
    symlinkSync(file, join(dir, 'link.md'));
    expectRefused(run(['--file', path.replace('DIR', dir)]), reason);
  });
});

describe('when GitHub can’t be trusted, nothing is filed', () => {
  it.each([
    ['fail', 'gh is down'],
    ['', 'not JSON'],
    ['[{"number":1', 'not JSON'],
    ['{}', 'JSON array'],
    ['null', 'JSON array'],
    ['[null]', 'without a number and title'],
    ['[{"title":"x"}]', 'without a number and title'],
    ['[{"number":"1","title":"x"}]', 'without a number and title'],
    ['[{"number":1,"title":null}]', 'without a number and title'],
    [JSON.stringify(Array(5000).fill({ number: 1, title: 'x' })), 'may be truncated'],
  ])('listing gives %.40j', (list, reason) => {
    expectRefused(runWith(two, { LIST: list }), reason);
  });

  it('reports a failure to file', () => {
    expectRefused(runWith(two, { CREATE: 'fail' }), 'gh is down');
  });
});
