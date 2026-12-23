import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { playMatch, serializeLog } from '@bot-arena/engine';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { check, compareReruns } from '../src/check.ts';
import type { Batch, Order, PlayedBatch } from '../src/check.ts';
import { matchAt } from '../src/matches.ts';
import { runCli, times } from './helpers.ts';

it('1,000 matches on random seeds give identical logs in a separate process', () => {
  const { status, stdout, stderr } = runCli(['check']);
  // The output has the seed that repeats this check.
  expect(status, stdout + stderr).toBe(0);
  expect(stdout).toMatch(
    /^Checking 1000 matches\. To repeat: check --matches 1000 --seed [0-9a-f]{6}\nAll 1000 logs were identical, byte for byte, when played again in a separate process \(8 processes in all\)\.\n$/,
  );
});

it('a random check uses a new seed each time, and a given seed is kept', async () => {
  const print = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  onTestFinished(() => {
    print.mockRestore();
  });
  /** The seed that the matches are played with, which also has to be the one printed. */
  const seedOf = async (args: string[]) => {
    let used = '';
    await check(['--matches', '1', ...args], (start) => {
      used = start;
      return Promise.resolve({ different: [], processes: 2 });
    });
    const [first] = print.mock.calls.splice(0);
    expect(first).toEqual([`Checking 1 matches. To repeat: check --matches 1 --seed ${used}`]);
    return used;
  };
  expect(await seedOf(['--seed', '00002a'])).toBe('00002a');
  expect(new Set([await seedOf([]), await seedOf([]), await seedOf([])]).size).toBeGreaterThan(1);
});

describe('the list of matches', () => {
  it('has different seeds and every pairing, and is the same every time', () => {
    const list = times(1000, (index) => matchAt('8f3a2c', index));
    expect(times(1000, (index) => matchAt('8f3a2c', index))).toEqual(list);
    expect(new Set(list.map(({ input }) => input.seed)).size).toBeGreaterThan(990);
    expect(new Set(list.map(({ name }) => name.replace(/,.*/, ''))).size).toBe(9);
    expect(matchAt('8f3a2d', 0).input.seed).not.toBe(matchAt('8f3a2c', 0).input.seed);
  });
});

/** Plays a batch here, as if in two processes. `change` can alter what the second one returns. */
function playHere(change: (logs: string[], batch: Batch) => string[]) {
  return (batch: Batch, order: Order): Promise<PlayedBatch> => {
    const logs = times(batch.count, (index) =>
      serializeLog(playMatch(matchAt(batch.start, batch.from + index).input).log),
    );
    if (order === 'forwards') return Promise.resolve({ process: '1', logs });
    return Promise.resolve({ process: '2', logs: change(logs, batch).toReversed() });
  };
}

describe('the comparison', () => {
  it('finds every log with a single byte changed', async () => {
    const play = playHere((logs, { from }) =>
      logs.map((log, index) =>
        [3, 251, 599].includes(from + index) ? log.replace('"turn":1}', '"turn":2}') : log,
      ),
    );
    expect(await compareReruns('8f3a2c', 600, play)).toEqual({
      different: [3, 251, 599],
      processes: 2,
    });
  });

  it('finds nothing when the logs are the same', async () => {
    const same = playHere((logs) => logs);
    expect(await compareReruns('8f3a2c', 20, same)).toEqual({ different: [], processes: 2 });
  });

  it('fails if a process returns too few logs', async () => {
    const play = playHere((logs) => logs.slice(1));
    await expect(compareReruns('8f3a2c', 20, play)).rejects.toThrow(
      'Process 2 returned 19 of 20 logs.',
    );
  });

  it('stops the other processes if one fails', async () => {
    const signals: AbortSignal[] = [];
    const play = (_: Batch, __: Order, signal: AbortSignal): Promise<PlayedBatch> => {
      signals.push(signal);
      return Promise.reject(new Error('It crashed.'));
    };
    await expect(compareReruns('8f3a2c', 1000, play)).rejects.toThrow('It crashed.');
    expect(signals.length).toBeGreaterThan(0);
    expect(signals.every(({ aborted }) => aborted)).toBe(true);
  });

  it('makes the command fail and name the first match that differs', async () => {
    const { name } = matchAt('8f3a2c', 5);
    const result = check(['--matches', '20', '--seed', '8f3a2c'], () =>
      Promise.resolve({ different: [5, 9], processes: 2 }),
    );
    await expect(result).rejects.toThrow(
      `2 of 20 matches gave a different log when played again. The first is ${name}.`,
    );
  });
});

it('a batch comes from a process of its own, in the order asked for', () => {
  const play = (order: Order) => {
    const script = resolve(import.meta.dirname, '../src/batch.ts');
    const args = [script, '8f3a2c', '7', '3', order];
    const { pid, stdout } = spawnSync(process.execPath, args, { encoding: 'utf8' });
    const [id, ...logs] = stdout.split('\n');
    expect(id).toBe(String(pid));
    return logs;
  };
  const logs = [7, 8, 9].map((index) =>
    serializeLog(playMatch(matchAt('8f3a2c', index).input).log),
  );
  expect(play('forwards')).toEqual(logs);
  expect(play('backwards')).toEqual(logs.toReversed());
});
