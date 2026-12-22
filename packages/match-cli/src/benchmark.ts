import { arch, cpus, platform } from 'node:os';
import { MAX_TURNS } from '@bot-arena/contracts';
import { playMatch } from '@bot-arena/engine';
import type { MatchInput } from '@bot-arena/engine';
import { readArgs, readNumber } from './args.ts';
import { CliError } from './errors.ts';
import { fullScript } from './full-script.ts';
import { matchAt } from './matches.ts';

/** The PRD's target for one 200-turn match, in milliseconds. */
export const LIMIT = 50;

const INPUTS = 20;

const reachesTheLimit = (input: MatchInput) => playMatch(input).log.result.turns === MAX_TURNS;

/** Different matches of the list for seed 000000 that last 200 turns, always the same ones. */
function longMatches(change: (input: MatchInput) => MatchInput): MatchInput[] {
  const found: MatchInput[] = [];
  for (let index = 0; found.length < INPUTS; index += 1) {
    const input = change(matchAt('000000', index).input);
    if (reachesTheLimit(input)) found.push(input);
  }
  return found;
}

/** What is timed. Finding the matches also plays each one once, which warms up the engine. */
export const workloads = () => [
  { name: 'Built-in bots', inputs: longMatches((input) => input) },
  {
    name: 'Both scripts at 100 instructions every turn',
    inputs: longMatches((input) => ({ ...input, scripts: { A: fullScript, B: fullScript } })),
  },
];

export interface Times {
  median: number;
  p95: number;
  slowest: number;
}

/**
 * Times `runs` calls of `playMatch`, taking turns with the inputs. Each figure is the time of a
 * real run: the smallest that at least half, or 95%, of the runs didn't exceed.
 */
export function timeMatches(
  inputs: readonly MatchInput[],
  runs: number,
  now = () => performance.now(),
): Times {
  const times: number[] = [];
  while (times.length < runs) {
    for (const input of inputs.slice(0, runs - times.length)) {
      const started = now();
      playMatch(input);
      times.push(now() - started);
    }
  }
  times.sort((a, b) => a - b);
  const percentile = (percent: number) => times[Math.ceil((percent * runs) / 100) - 1] ?? NaN;
  return { median: percentile(50), p95: percentile(95), slowest: percentile(100) };
}

/** Prints how long 200-turn matches take. Fails if a 95th percentile isn't under the limit. */
export function benchmark(args: string[], time: typeof timeMatches = timeMatches): void {
  const { values } = readArgs(args, ['runs']);
  const runs = readNumber('runs', values.runs, { min: 20, max: 20_000, fallback: 2000 });
  const processor = cpus()[0]?.model ?? 'unknown processor';
  console.log(`${processor}, ${platform()} ${arch()}, Node ${process.versions.node}`);
  console.log(
    `${runs} runs of each kind, spread over ${INPUTS} different ${MAX_TURNS}-turn matches`,
  );
  console.log('Timed: playMatch, which checks the scripts, plays the match and records the traces');

  const slow: string[] = [];
  for (const { name, inputs } of workloads()) {
    const { median, p95, slowest } = time(inputs, runs);
    const [half, most, all] = [median, p95, slowest].map((ms) => `${ms.toFixed(2)} ms`);
    console.log(`${name}: median ${half}, 95th percentile ${most}, slowest ${all}`);
    if (!(p95 < LIMIT)) slow.push(name);
  }
  if (slow.length > 0) {
    throw new CliError(`The 95th percentile isn’t under ${LIMIT} ms for: ${slow.join('; ')}.`);
  }
}
