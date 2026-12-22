// Tests `pnpm test:e2e` itself, by starting other runs of it on their own ports.
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { createServer, type Server } from 'node:net';
import { networkInterfaces } from 'node:os';
import { resolve } from 'node:path';
import { expect, test as base } from '@playwright/test';

const root = resolve(import.meta.dirname, '../../..');
const hasIPv6 = Object.values(networkInterfaces()).some((addresses) =>
  addresses?.some(({ address }) => address === '::1'),
);

type Ports = Record<'WEB_PORT' | 'API_PORT', number>;
interface Result {
  code: number | null;
  output: string;
}
interface Harness {
  /** Listens on a port that was free, until the test ends. */
  listen: (host?: string) => Promise<number>;
  /** Two ports that were free a moment ago. */
  freePorts: () => Promise<Ports>;
  /** Runs `pnpm test:e2e <args>` to its end. */
  run: (args: string[], env: Record<string, string | number>) => Promise<Result>;
}

async function open(host: string): Promise<{ server: Server; port: number }> {
  const server = createServer().listen(0, host);
  await once(server, 'listening');
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('no port was assigned');
  return { server, port: address.port };
}

const test = base.extend<{ harness: Harness }>({
  // Playwright requires the first argument to be a destructuring pattern.
  // eslint-disable-next-line no-empty-pattern
  harness: async ({}, use) => {
    const servers: Server[] = [];
    const runs: ChildProcess[] = [];

    await use({
      listen: async (host = '127.0.0.1') => {
        const { server, port } = await open(host);
        servers.push(server);
        return port;
      },
      freePorts: async () => {
        const web = await open('127.0.0.1');
        const api = await open('127.0.0.1');
        await Promise.all([web, api].map(({ server }) => once(server.close(), 'close')));
        return { WEB_PORT: web.port, API_PORT: api.port };
      },
      run: async (args, env) => {
        const inherited = Object.entries(process.env).filter(
          ([name]) => !/^(TEST_|PLAYWRIGHT_|PW_|CI$|GITHUB_|FORCE_COLOR$)/.test(name),
        );
        const child = spawn('pnpm', ['test:e2e', ...args], {
          cwd: root,
          detached: true,
          env: {
            ...Object.fromEntries(inherited),
            ...Object.fromEntries(
              Object.entries(env).map(([name, value]) => [name, String(value)]),
            ),
          },
        });
        runs.push(child);
        let output = '';
        child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
        child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()));
        const [code] = (await once(child, 'close')) as [number | null];
        return { code, output };
      },
    });

    for (const server of servers) server.close();
    for (const { pid, exitCode, signalCode } of runs) {
      // A run that is still going has its own process group, which includes its servers.
      if (pid !== undefined && exitCode === null && signalCode === null) process.kill(-pid);
    }
  },
});

test('a file argument runs only that file, in all three browsers', async ({ harness }) => {
  for (const file of ['home.spec.ts', 'e2e/home.spec.ts', 'apps/web/e2e/home.spec.ts']) {
    const { code, output } = await harness.run([file, '--list'], await harness.freePorts());

    expect(code, output).toBe(0);
    const tests = output.match(/^ +\[\w+\] › [\w.]+/gm)?.map((line) => line.trim());
    expect(tests).toEqual([
      '[chromium] › home.spec.ts',
      '[firefox] › home.spec.ts',
      '[webkit] › home.spec.ts',
    ]);
  }
});

test('two runs on different ports work at the same time', async ({ harness }) => {
  const ports = [await harness.freePorts(), await harness.freePorts()];

  const results = await Promise.all(ports.map((env) => harness.run(['home.spec.ts'], env)));

  for (const [index, { code, output }] of results.entries()) {
    expect(code, output).toBe(0);
    expect(output).toContain('3 passed');
    const report = `apps/web/playwright-report/${ports[index]?.WEB_PORT ?? ''}/index.html`;
    expect(existsSync(resolve(root, report)), report).toBe(true);
  }
});

for (const name of ['WEB_PORT', 'API_PORT'] as const) {
  for (const host of ['127.0.0.1', '::1', '0.0.0.0']) {
    test(`a run stops if ${name} is taken on ${host}`, async ({ harness }) => {
      test.skip(host === '::1' && !hasIPv6, 'this machine has no IPv6 loopback address');
      const taken = await harness.listen(host);
      const env = { ...(await harness.freePorts()), [name]: taken };

      const { code, output } = await harness.run(['home.spec.ts'], env);

      expect(code, output).toBe(1);
      expect(output).toContain(
        `Port ${taken} is already in use. Set ${name} to a free port and try again.`,
      );
      expect(output).not.toContain('Running');
    });
  }
}

test('a run stops if its ports are the same or not numbers', async ({ harness }) => {
  const { WEB_PORT } = await harness.freePorts();

  const same = await harness.run([], { WEB_PORT, API_PORT: WEB_PORT });
  expect(same.code).toBe(1);
  expect(same.output).toContain(`WEB_PORT and API_PORT are both ${WEB_PORT}.`);

  const invalid = await harness.run([], { WEB_PORT: '80a', API_PORT: 1 });
  expect(invalid.code).toBe(1);
  expect(invalid.output).toContain('WEB_PORT must be a whole number from 1 to 65535');
});
