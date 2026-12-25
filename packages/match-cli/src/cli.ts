import { benchmark } from './benchmark.ts';
import { check } from './check.ts';
import { CliError, oneLine, show } from './errors.ts';
import { play } from './play.ts';
import { climbLadder } from './rivals.ts';
import { tournament } from './tournament.ts';

const usage = `Usage: pnpm match <command>

play <script A> <script B> --seed <seed>   Play one match and print the result
  --log <file>       Write the event log, exactly as it is stored and hashed
  --trace-a <file>   Write what bot A's script did each turn. Private to its owner
  --trace-b <file>   The same for bot B
  --force            Replace files that already exist
check                Play matches twice, in separate processes, and compare the logs
  --matches <n>      How many, from 1 to 10000. The default is 1000
  --seed <seed>      Repeat an earlier check. The default is random
benchmark            Time 200-turn matches. Fails if the 95th percentile is 50 ms or more
  --runs <n>         Runs of each kind, from 20 to 20000. The default is 2000
tournament           Play 13 bots against each other and print the tables in docs/balance.md
  --seeds <n>        Starting positions for each pairing, from 1 to 10000. The default is 2000
  --seed <seed>      Use another list of starting positions. The default is 000000
rivals               Play example bots against practice's rivals and print their tables there
  --challenges <n>   Sets of ten starts for each, from 1 to 5000. The default is 500
  --seed <seed>      Use another list of starting positions. The default is 000000

A seed is six lowercase hexadecimal digits, like 8f3a2c.`;

/** Runs a command. Throws a `CliError` if it fails for a reason the user can fix. */
export async function run([command, ...args]: string[]): Promise<void> {
  if (command === '--help' || args.includes('--help')) {
    console.log(usage);
    return;
  }
  switch (command) {
    case 'play':
      play(args);
      return;
    case 'check':
      await check(args);
      return;
    case 'benchmark':
      benchmark(args);
      return;
    case 'tournament':
      tournament(args);
      return;
    case 'rivals':
      climbLadder(args);
      return;
    default: {
      const problem =
        command === undefined ? 'A command is missing' : `“${show(command)}” isn’t a command`;
      throw new CliError(
        `${problem}. Use play, check, benchmark, tournament or rivals, or --help for more.`,
      );
    }
  }
}

/** Runs a command and prints any error meant for the user. Returns the exit code. */
export async function main(args: string[]): Promise<0 | 1> {
  try {
    await run(args);
    return 0;
  } catch (error) {
    // Anything else is a bug in the runner, where the stack trace helps.
    if (!(error instanceof CliError)) throw error;
    console.error(oneLine(`Error: ${error.message}`));
    return 1;
  }
}
