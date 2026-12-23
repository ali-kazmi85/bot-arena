// The command-line match runner. `pnpm match --help` lists what it can do.
import { main } from './cli.ts';

process.exitCode = await main(process.argv.slice(2));
