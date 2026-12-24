import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '..');
// Listed from disk, so that a new package is covered as soon as it exists.
const packages = ['apps', 'packages'].flatMap((group) =>
  readdirSync(join(root, group), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => `${group}/${entry.name}`),
);
let copy: string;

function pnpm(...args: string[]) {
  const { status, stdout, stderr } = spawnSync('pnpm', args, {
    cwd: copy,
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1' },
  });
  return { status, output: stdout + stderr };
}

/** Adds `name` with `content` to every package. */
function addToEveryPackage(name: string, content: string) {
  for (const path of packages) writeFileSync(join(copy, path, 'src', name), content);
}

beforeAll(() => {
  copy = mkdtempSync(join(tmpdir(), 'bot-arena-check-'));
  const files = execFileSync('git', ['ls-files', '-coz', '--exclude-standard'], {
    cwd: root,
    encoding: 'utf8',
  });
  for (const file of files.split('\0')) {
    // Without the repo's own tests, or the copy would run them all a second time. That can't change
    // the outcome here: each check below has to fail because of the files it adds. A deleted file is
    // still listed until committed.
    if (file === '' || /\.test\.tsx?$/.test(file) || !existsSync(join(root, file))) continue;
    cpSync(join(root, file), join(copy, file));
  }
  const install = pnpm('install', '--frozen-lockfile', '--prefer-offline');
  expect(install.status, install.output).toBe(0);
}, 300_000);

afterEach(() => {
  for (const path of packages) {
    for (const name of ['broken.ts', 'broken.test.ts', 'imports.ts']) {
      rmSync(join(copy, path, 'src', name), { force: true });
    }
  }
});

afterAll(() => {
  rmSync(copy, { recursive: true, force: true });
});

it.each([
  {
    problem: 'a lint error',
    file: 'broken.ts',
    content: 'export let value = 1;\nif (value) {\n}\n',
    report: 'no-empty',
  },
  {
    problem: 'a type error',
    file: 'broken.ts',
    content: "export const value: number = 'text';\n",
    report: 'TS2322',
  },
  {
    problem: 'a failing unit test',
    file: 'broken.test.ts',
    content:
      "import { expect, it } from 'vitest';\n\nit('fails', () => {\n  expect(1).toBe(2);\n});\n",
    report: 'expected 1 to be 2',
  },
])(
  'pnpm check fails on $problem in any package',
  ({ file, content, report }) => {
    addToEveryPackage(file, content);

    const { status, output } = pnpm('check');

    expect(status, output).not.toBe(0);
    expect(output).toContain(report);
    for (const path of packages) {
      expect(output, `nothing reported for ${path}`).toMatch(
        new RegExp(`${path}/src/${file.replaceAll('.', '\\.')}|${path} typecheck: src/${file}`),
      );
    }
  },
  300_000,
);

it('lets the engine import the contracts', () => {
  const code = `import { arena1, programSchema } from '@bot-arena/contracts';
import type { EventLog, Program } from '@bot-arena/contracts';

export const wallCount: number = arena1.walls.length;
export const empty: Program = programSchema.parse({ astVersion: 1, body: [] });
export const turnsIn = (log: EventLog): number => log.result.turns;
`;
  writeFileSync(join(copy, 'packages/engine/src/imports.ts'), code);

  const lint = pnpm('exec', 'eslint', '--max-warnings', '0', 'packages/engine');
  expect(lint.status, lint.output).toBe(0);
  const types = pnpm('--filter', '@bot-arena/engine', 'typecheck');
  expect(types.status, types.output).toBe(0);
}, 300_000);
