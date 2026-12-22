// Runs before Playwright, which clears the output folder before it looks at the ports. Without
// this, starting a second run on a busy port would delete the first run's files.
import { e2ePorts, isTaken } from './ports.ts';

async function problems(): Promise<string[]> {
  const ports = e2ePorts();
  if (ports.WEB_PORT === ports.API_PORT) {
    return [`WEB_PORT and API_PORT are both ${ports.WEB_PORT}. Give them different ports.`];
  }
  const found: string[] = [];
  for (const [name, port] of Object.entries(ports)) {
    if (await isTaken(port)) {
      found.push(`Port ${port} is already in use. Set ${name} to a free port and try again.`);
    }
  }
  return found;
}

const found = await problems().catch((error: unknown) => [
  error instanceof Error ? error.message : String(error),
]);
for (const message of found) console.error(message);
if (found.length > 0) process.exitCode = 1;
