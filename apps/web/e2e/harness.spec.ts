// Tests `pnpm test:e2e` itself, by starting other runs of it on their own ports.
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:net';
import { networkInterfaces } from 'node:os';
import { resolve } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { expect, test as base } from '@playwright/test';
import { isTaken } from './ports.ts';

const root = resolve(import.meta.dirname, '../../..');
const hasIPv6 = Object.values(networkInterfaces()).some((addresses) =>
  addresses?.some(({ address }) => address === '::1'),
);

type Ports = Record<'WEB_PORT' | 'API_PORT', number>;
type Env = Record<keyof Ports, string | number> & { E2E_BROWSERS?: string };
interface Result {
  code: number | null;
  output: string;
}
interface Run {
  /**
   * Signals the run's whole process group, as a terminal or a supervisor does. False if the
   * group has already ended.
   */
  signal: (name: NodeJS.Signals) => boolean;
  result: Promise<Result>;
}
interface Harness {
  /** Listens on a port that was free, until the test ends. */
  listen: (host?: string) => Promise<number>;
  /** Two ports that were free a moment ago. */
  freePorts: () => Promise<Ports>;
  /** Starts `pnpm test:e2e <args>` in a process group of its own. */
  start: (args: string[], env: Env) => Run;
  /** Runs `pnpm test:e2e <args>` to its end. */
  run: (args: string[], env: Env) => Promise<Result>;
}

async function open(host: string): Promise<{ server: Server; port: number }> {
  const server = createServer().listen(0, host);
  await once(server, 'listening');
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('no port was assigned');
  return { server, port: address.port };
}

const given = new Set<number>();

/**
 * A port that was free a moment ago and that no other test here has. Once closed, a port can be
 * handed out again, and two runs on one port delete each other's files.
 */
async function unusedPort(): Promise<number> {
  const { parallelIndex, config } = base.info();
  for (;;) {
    const { server, port } = await open('127.0.0.1');
    await once(server.close(), 'close');
    // Each worker keeps to its own share of the ports. Linux mostly gives out odd ones, so
    // the last bit can't decide the share.
    if ((port >> 1) % config.workers !== parallelIndex || given.has(port)) continue;
    given.add(port);
    return port;
  }
}

const test = base.extend<{ harness: Harness }>({
  // Playwright requires the first argument to be a destructuring pattern.
  // eslint-disable-next-line no-empty-pattern
  harness: async ({}, use) => {
    const servers: Server[] = [];
    const runs: ChildProcess[] = [];
    const usedPorts: (string | number)[] = [];

    const start: Harness['start'] = (args, env) => {
      usedPorts.push(env.WEB_PORT);
      // PLAYWRIGHT_BROWSERS_PATH stays: in CI the browsers aren't in the default folder.
      // E2E_BROWSERS goes, so that these tests don't depend on how the outer run was started.
      const inherited = Object.entries(process.env).filter(
        ([name]) =>
          !/^(TEST_|PLAYWRIGHT_(?!BROWSERS_PATH$)|PW_|E2E_BROWSERS$|CI$|GITHUB_|FORCE_COLOR$)/.test(
            name,
          ),
      );
      const child = spawn('pnpm', ['test:e2e', ...args], {
        cwd: root,
        detached: true,
        env: {
          ...Object.fromEntries(inherited),
          E2E_NESTED: '1',
          ...Object.fromEntries(Object.entries(env).map(([name, value]) => [name, String(value)])),
        },
      });
      runs.push(child);
      let output = '';
      child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
      child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()));
      const result = once(child, 'close').then(([code]) => ({
        code: code as number | null,
        output,
      }));
      return {
        result,
        signal: (name) => {
          if (child.pid === undefined) throw new Error('the run did not start');
          try {
            return process.kill(-child.pid, name);
          } catch (error) {
            // macOS answers EPERM for a group whose processes have exited but aren't reaped yet.
            if (['ESRCH', 'EPERM'].includes((error as NodeJS.ErrnoException).code ?? ''))
              return false;
            throw error;
          }
        },
      };
    };

    await use({
      listen: async (host = '127.0.0.1') => {
        const { server, port } = await open(host);
        servers.push(server);
        return port;
      },
      freePorts: async () => ({ WEB_PORT: await unusedPort(), API_PORT: await unusedPort() }),
      start,
      run: (args, env) => start(args, env).result,
    });

    for (const server of servers) server.close();
    for (const child of runs) {
      if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) continue;
      const closed = once(child, 'close');
      process.kill(-child.pid, 'SIGINT');
      await closed;
    }
    for (const port of usedPorts) {
      for (const folder of [
        'playwright-report',
        'test-results',
        'node_modules/.vite',
        'node_modules/.cache/e2e',
      ]) {
        rmSync(resolve(root, 'apps/web', folder, String(port)), { recursive: true, force: true });
      }
    }
  },
});

/** The tests that a run with `--list` printed, as `[project] › file`. */
const listed = (output: string) =>
  output.match(/^ +\[\w+\] › [\w.]+/gm)?.map((line) => line.trim());

test('a file argument runs only that file, once, in Chromium', async ({ harness }) => {
  for (const file of ['health.spec.ts', 'e2e/health.spec.ts', 'apps/web/e2e/health.spec.ts']) {
    const { code, output } = await harness.run([file, '--list'], await harness.freePorts());

    expect(code, output).toBe(0);
    expect(listed(output)).toEqual(['[chromium] › health.spec.ts']);
  }
});

test('E2E_BROWSERS=all runs all three browsers, and an empty value only Chromium', async ({
  harness,
}) => {
  for (const [E2E_BROWSERS, browsers] of [
    ['all', ['chromium', 'firefox', 'webkit']],
    ['', ['chromium']],
  ] as const) {
    const env = { ...(await harness.freePorts()), E2E_BROWSERS };
    const { code, output } = await harness.run(['health.spec.ts', '--list'], env);

    expect(code, output).toBe(0);
    expect(listed(output)).toEqual(browsers.map((name) => `[${name}] › health.spec.ts`));
  }
});

test('a run stops if E2E_BROWSERS has an unknown value', async ({ harness }) => {
  for (const E2E_BROWSERS of ['firefox', 'ALL', ' all', 'all,webkit', ' ', 'älle']) {
    const env = { ...(await harness.freePorts()), E2E_BROWSERS };
    const { code, output } = await harness.run(['health.spec.ts', '--list'], env);

    expect(code, output).toBe(1);
    expect(output).toContain(
      `E2E_BROWSERS must be "all", or unset for Chromium only, but it is "${E2E_BROWSERS}".`,
    );
  }
});

test('two runs on different ports work at the same time', async ({ harness }) => {
  const ports = [await harness.freePorts(), await harness.freePorts()];

  const results = await Promise.all(ports.map((env) => harness.run(['health.spec.ts'], env)));

  for (const [index, { code, output }] of results.entries()) {
    expect(code, output).toBe(0);
    expect(output).toContain(' 1 passed');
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

      // Stands for the output of the run that has the port, which has to survive.
      const results = resolve(root, `apps/web/test-results/${env.WEB_PORT}`);
      mkdirSync(results, { recursive: true });
      writeFileSync(resolve(results, 'trace.zip'), '');

      const { code, output } = await harness.run(['health.spec.ts'], env);

      expect(code, output).toBe(1);
      expect(output).toContain(
        `Port ${taken} is already in use. Set ${name} to a free port and try again.`,
      );
      expect(existsSync(resolve(results, 'trace.zip')), 'the other run lost its files').toBe(true);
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

// The API is ready first, while the web app is still being built.
const starting = { moment: 'while its servers start', awaited: ['API_PORT'] } as const;
const up = { moment: 'once its servers are up', awaited: ['API_PORT', 'WEB_PORT'] } as const;

for (const { signals, moment, awaited } of [
  { signals: ['SIGINT'], ...starting },
  { signals: ['SIGTERM'], ...starting },
  { signals: ['SIGHUP'], ...starting },
  { signals: ['SIGINT'], ...up },
  { signals: ['SIGTERM'], ...up },
  { signals: ['SIGHUP'], ...up },
  { signals: Array<'SIGTERM'>(5).fill('SIGTERM'), ...up },
  { signals: Array<'SIGHUP'>(5).fill('SIGHUP'), ...up },
  { signals: ['SIGTERM', 'SIGHUP'], ...up },
  { signals: ['SIGHUP', 'SIGTERM'], ...up },
] as const) {
  test(`${signals.join(', ')} to a run ${moment} frees its ports`, async ({ harness }) => {
    const ports = await harness.freePorts();
    const run = harness.start(['health.spec.ts'], ports);
    for (const name of awaited) {
      await expect
        .poll(() => isTaken(ports[name]), { intervals: [50], timeout: 60_000 })
        .toBe(true);
    }

    for (const [index, signal] of signals.entries()) {
      // Close enough to arrive before the run has ended, but not merged into one signal.
      if (index > 0) await setTimeout(1);
      if (!run.signal(signal)) break;
    }
    const { code, output } = await run.result;

    expect(code, output).not.toBe(0);
    // Long enough for a server that was still starting to begin listening.
    await setTimeout(2_000);
    expect(await isTaken(ports.WEB_PORT), 'the web server is still running').toBe(false);
    expect(await isTaken(ports.API_PORT), 'the API is still running').toBe(false);
  });
}
