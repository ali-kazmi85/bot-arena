import { execFile } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { randomSeed, readArgs, readNumber, readSeed } from './args.ts';
import { CliError } from './errors.ts';
import { matchAt } from './matches.ts';

export interface Batch {
  /** The seed of the list of matches. */
  start: string;
  from: number;
  count: number;
}

export type Order = 'forwards' | 'backwards';

export interface PlayedBatch {
  /** The ID of the process that played it. */
  process: string;
  /** Each match's event log, in the order it was played. */
  logs: string[];
}

const BATCH_SIZE = 250;

async function playInNewProcess(
  { start, from, count }: Batch,
  order: Order,
  signal: AbortSignal,
): Promise<PlayedBatch> {
  const script = join(import.meta.dirname, 'batch.ts');
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [script, start, String(from), String(count), order],
    // Latin-1 gives each byte a character of its own, so comparing text compares bytes.
    { encoding: 'latin1', maxBuffer: Infinity, signal },
  );
  const [id = '', ...logs] = stdout.split('\n');
  return { process: id, logs };
}

/**
 * Plays every match in two separate processes and compares the logs byte for byte. The second
 * process plays them in the opposite order, so that anything left over from one match and used in
 * the next shows up too. Returns the matches that differ and how many processes took part.
 */
export async function compareReruns(
  start: string,
  count: number,
  playBatch = playInNewProcess,
): Promise<{ different: number[]; processes: number }> {
  const different: number[] = [];
  const processes = new Set<string>();
  const batches: Batch[] = [];
  for (let from = 0; from < count; from += BATCH_SIZE) {
    batches.push({ start, from, count: Math.min(BATCH_SIZE, count - from) });
  }

  const stop = new AbortController();
  const compareNext = async (): Promise<void> => {
    for (let batch = batches.shift(); batch; batch = batches.shift()) {
      const [first, second] = await Promise.all([
        playBatch(batch, 'forwards', stop.signal),
        playBatch(batch, 'backwards', stop.signal),
      ]);
      for (const { logs, process } of [first, second]) {
        processes.add(process);
        if (logs.length !== batch.count) {
          throw new Error(`Process ${process} returned ${logs.length} of ${batch.count} logs.`);
        }
      }
      const again = second.logs.toReversed();
      for (const [index, log] of first.logs.entries()) {
        if (log !== again[index]) different.push(batch.from + index);
      }
    }
  };
  const pairs = Math.min(4, Math.ceil(availableParallelism() / 2));
  try {
    await Promise.all(Array.from({ length: pairs }, compareNext));
  } finally {
    stop.abort(); // If one process fails, the others stop too.
  }
  return { different: different.sort((a, b) => a - b), processes: processes.size };
}

/** Checks that matches between the built-in bots give identical logs when played again. */
export async function check(args: string[], compare = compareReruns): Promise<void> {
  const { values } = readArgs(args, ['matches', 'seed']);
  const count = readNumber('matches', values.matches, { min: 1, max: 10_000, fallback: 1000 });
  const start = values.seed === undefined ? randomSeed() : readSeed(values.seed);
  // Printed first, so that a check that fails in any way can be repeated.
  console.log(`Checking ${count} matches. To repeat: check --matches ${count} --seed ${start}`);

  const { different, processes } = await compare(start, count);
  const [first] = different;
  if (first !== undefined) {
    throw new CliError(
      `${different.length} of ${count} matches gave a different log when played again. The first is ${matchAt(start, first).name}.`,
    );
  }
  console.log(
    `All ${count} logs were identical, byte for byte, when played again in a separate process (${processes} processes in all).`,
  );
}
