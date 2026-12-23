import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';

const picker = resolve(import.meta.dirname, '../factory/next.sh');

interface Issue {
  number: number;
  labels?: string[];
  dependsOn?: number;
  closed?: boolean;
}

// Stands in for GitHub: filters issues.json by label and state. No issue has label events.
const stub = `#!${process.execPath}
const { spawnSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const args = process.argv.slice(2);
const option = (name) => args[args.indexOf(name) + 1];
const command = args.slice(0, 2).join(' ');
if (args[0] === 'api') console.log('[]');
else if (command === 'issue list') {
  const issues = JSON.parse(readFileSync(__dirname + '/issues.json', 'utf8')).filter(
    (issue) =>
      issue.state === option('--state') &&
      issue.labels.some(({ name }) => name === option('--label')),
  );
  const filter = args.includes('--jq') ? option('--jq') : '.';
  process.stdout.write(
    spawnSync('jq', ['-c', filter], { input: JSON.stringify(issues), encoding: 'utf8' }).stdout,
  );
} else throw new Error('unexpected: ' + command);
`;

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'bot-arena-picker-'));
  writeFileSync(join(dir, 'gh'), stub, { mode: 0o755 });
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function pick(issues: Issue[], extraLabels: string[] = []): unknown {
  const listed = issues.map(({ number, labels = [], dependsOn, closed }) => ({
    number,
    title: `Task ${number}`,
    state: closed ? 'closed' : 'open',
    body: `**Depends on:** ${dependsOn ? `#${dependsOn}` : 'none'}\n\n## Acceptance criteria\n\n- [ ] Works.\n`,
    labels: ['factory', ...labels, ...extraLabels].map((name) => ({ name })),
  }));
  writeFileSync(join(dir, 'issues.json'), JSON.stringify(listed));
  const { status, stdout, stderr } = spawnSync('bash', [picker], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${dir}:${process.env['PATH']}` },
  });
  expect(status, stderr).toBe(0);
  return JSON.parse(stdout);
}

it.each<{ outcome: string; issues: Issue[]; expected: object }>([
  {
    outcome: 'a ready issue, by priority',
    issues: [{ number: 1 }, { number: 2, labels: ['factory:p1'] }, { number: 3 }],
    expected: { status: 'ready', number: 2 },
  },
  {
    outcome: 'the lowest number in a tie',
    issues: [
      { number: 5, labels: ['factory:p1'] },
      { number: 4, labels: ['factory:p1'] },
    ],
    expected: { status: 'ready', number: 4 },
  },
  {
    outcome: 'an issue whose dependency is closed',
    issues: [
      { number: 1, closed: true },
      { number: 2, dependsOn: 1 },
    ],
    expected: { status: 'ready', number: 2 },
  },
  {
    outcome: 'an issue in progress',
    issues: [{ number: 1 }, { number: 2, labels: ['factory:in-progress'] }],
    expected: { status: 'resume', number: 2 },
  },
  {
    outcome: 'nothing, when every issue is waiting',
    issues: [
      { number: 1, labels: ['factory:blocked'] },
      { number: 2, dependsOn: 1 },
      { number: 3, labels: ['factory:triage'] },
    ],
    expected: { status: 'blocked', open: [1, 2, 3] },
  },
  {
    outcome: 'nothing, when every issue is closed',
    issues: [{ number: 1, closed: true }],
    expected: { status: 'empty' },
  },
])('picks $outcome, with or without factory:decisions', ({ issues, expected }) => {
  const without = pick(issues);

  expect(without).toMatchObject(expected);
  expect(pick(issues, ['factory:decisions'])).toEqual(without);
});
