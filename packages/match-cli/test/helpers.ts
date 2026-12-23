import { spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { onTestFinished, vi } from 'vitest';
import { main } from '../src/cli.ts';

// These tests start processes, which can take a while on a busy machine.
vi.setConfig({ testTimeout: 60_000 });

export const times = <T>(count: number, make: (index: number) => T) =>
  Array.from({ length: count }, (_, index) => make(index));

/** A repeatable random source (mulberry32). Returns whole numbers from 0 up to `limit`. */
export function randomFrom(seed: number): (limit: number) => number {
  let state = seed;
  return (limit) => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % limit;
  };
}

/** A new folder that is removed after the test. */
export function newFolder(): string {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'bot-arena-match-')));
  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });
  return folder;
}

/** Runs the match runner as its own process, the way a user does. */
export function runCli(args: string[], cwd?: string) {
  const entry = resolve(import.meta.dirname, '../src/index.ts');
  const { status, stdout, stderr } = spawnSync(process.execPath, [entry, ...args], {
    cwd,
    encoding: 'utf8',
  });
  return { status, stdout, stderr };
}

/**
 * Runs a command like `runCli`, but in this process, which is many times cheaper. For tests of what
 * a command does, and not of the process around it.
 */
export async function runHere(args: string[], folder: string) {
  const printed = { stdout: '', stderr: '' };
  const log = vi.spyOn(console, 'log').mockImplementation((line: string) => {
    printed.stdout += `${line}\n`;
  });
  const error = vi.spyOn(console, 'error').mockImplementation((line: string) => {
    printed.stderr += `${line}\n`;
  });
  const before = process.cwd();
  process.chdir(folder);
  try {
    return { status: await main(args), ...printed };
  } finally {
    process.chdir(before);
    log.mockRestore();
    error.mockRestore();
  }
}
