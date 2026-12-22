import { measureProgram } from '@bot-arena/contracts';
import { playMatch } from '@bot-arena/engine';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { benchmark, LIMIT, timeMatches, workloads } from '../src/benchmark.ts';
import { fullScript } from '../src/full-script.ts';
import { matchAt } from '../src/matches.ts';
import { runCli } from './helpers.ts';

const [typical, full] = workloads();
if (!typical || !full) throw new Error('A workload is missing.');

describe('what is timed', () => {
  it.each([typical, full])('$name: 20 different matches that last 200 turns', ({ inputs }) => {
    expect(new Set(inputs.map(({ seed }) => seed)).size).toBe(20);
    for (const input of inputs) {
      expect(playMatch(input).log.result).toMatchObject({ reason: 'turn-limit', turns: 200 });
    }
  });

  it('includes scripts near the size limit that use all 100 instructions every turn', () => {
    expect(measureProgram(fullScript).nodes).toBe(491);
    for (const input of full.inputs) {
      expect(input.scripts).toEqual({ A: fullScript, B: fullScript });
      const { A, B } = playMatch(input).traces;
      const used = [...A.turns, ...B.turns].map(({ steps }) => steps.length);
      expect(used).toEqual(Array.from({ length: 400 }, () => 100));
    }
  });
});

describe('the times', () => {
  /** A clock that makes run number `n`, counted from 1, take `duration(n)`. */
  function clock(duration: (run: number) => number) {
    let calls = 0;
    let time = 0;
    return () => {
      calls += 1;
      if (calls % 2 === 0) time += duration(calls / 2);
      return time;
    };
  }
  const inputs = [matchAt('8f3a2c', 0).input, matchAt('8f3a2c', 1).input] as const;

  it('are the median, the 95th percentile and the slowest of all runs', () => {
    // 1 to 100 ms, in a mixed order.
    const mixed = clock((run) => (run * 37) % 101);
    expect(timeMatches(inputs, 100, mixed)).toEqual({ median: 50, p95: 95, slowest: 100 });
    const rising = clock((run) => run);
    expect(timeMatches(inputs, 21, rising)).toEqual({ median: 11, p95: 20, slowest: 21 });
  });

  it('cover playing the match', () => {
    const order: string[] = [];
    const [{ map, seed, scripts }] = inputs;
    const input = {
      seed,
      scripts,
      get map() {
        order.push('play');
        return map;
      },
    };
    timeMatches([input], 2, () => order.push('clock'));
    expect(order).toEqual(['clock', 'play', 'clock', 'clock', 'play', 'clock']);
  });

  // Other work on the machine only ever adds time, so the fastest run is the reliable one. On a
  // laptop it takes about 2 ms. `pnpm match benchmark` checks the 95th percentile.
  it('of the hardest matches are well under the limit', () => {
    let fastest = Infinity;
    for (let run = 0; run < 20; run += 1) {
      fastest = Math.min(fastest, timeMatches(full.inputs, 1).median);
    }
    expect(fastest).toBeLessThan(LIMIT);
  });
});

describe('the command', () => {
  it('fails if either 95th percentile is not under 50 ms', () => {
    const print = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    onTestFinished(() => {
      print.mockRestore();
    });
    const run = (typicalP95: number, fullP95: number) => () => {
      benchmark([], (inputs) => {
        const p95 = inputs[0]?.scripts.A === fullScript ? fullP95 : typicalP95;
        return { median: 1, p95, slowest: 80 };
      });
    };
    const tooSlow = 'The 95th percentile isn’t under 50 ms for: ';
    expect(run(49.99, 49.99)).not.toThrow();
    expect(run(50, 1)).toThrow(`${tooSlow}Built-in bots.`);
    expect(run(1, 50)).toThrow(`${tooSlow}Both scripts at 100 instructions every turn.`);
    expect(run(50, 50)).toThrow(`${tooSlow}Built-in bots; Both scripts`);
  });

  it('prints the machine, the runs and the times of both kinds of match', () => {
    const { status, stdout, stderr } = runCli(['benchmark', '--runs', '20']);
    const figures = String.raw`median \d+\.\d\d ms, 95th percentile \d+\.\d\d ms, slowest \d+\.\d\d ms`;
    expect(stdout).toMatch(/, Node 24\./);
    expect(stdout).toContain('20 runs of each kind, spread over 20 different 200-turn matches');
    expect(stdout).toMatch(new RegExp(`^Built-in bots: ${figures}$`, 'm'));
    expect(stdout).toMatch(
      new RegExp(`^Both scripts at 100 instructions every turn: ${figures}$`, 'm'),
    );
    // A busy machine may be too slow, but then the command has to say so.
    expect(status).toBe(stderr === '' ? 0 : 1);
  });
});
