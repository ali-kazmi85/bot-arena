// The command-line match runner. `pnpm match --help` lists what it can do.
import { run } from './cli.ts';
import { CliError, oneLine } from './errors.ts';

try {
  await run(process.argv.slice(2));
} catch (error) {
  // Anything else is a bug in the runner, where the stack trace helps.
  if (!(error instanceof CliError)) throw error;
  console.error(oneLine(`Error: ${error.message}`));
  process.exitCode = 1;
}
