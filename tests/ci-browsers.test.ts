import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '..');
const playwrightFolder = 'apps/web/node_modules/@playwright/test';
let folder: string;

function read(name: string): string {
  const path = join(folder, name);
  return existsSync(path) ? readFileSync(path, 'utf8') : '';
}

/** Runs the script in `cwd` with a `docker` that only records its arguments. */
function getBrowsers({ cwd = folder, dockerExitCode = 0 } = {}) {
  const docker = join(folder, 'bin/docker');
  writeFileSync(docker, `#!/bin/sh\necho "$@" >> "$DOCKER_CALLS"\nexit ${dockerExitCode}\n`);
  chmodSync(docker, 0o755);
  const { status, stdout } = spawnSync('bash', [join(root, 'scripts/ci-browsers.sh')], {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${join(folder, 'bin')}${delimiter}${process.env['PATH'] ?? ''}`,
      DOCKER_CALLS: join(folder, 'calls'),
      GITHUB_ENV: join(folder, 'env'),
    },
  });
  return { status, stdout, calls: read('calls'), env: read('env') };
}

function installPlaywright(version: string) {
  mkdirSync(join(folder, playwrightFolder), { recursive: true });
  writeFileSync(join(folder, playwrightFolder, 'package.json'), JSON.stringify({ version }));
}

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'bot-arena-ci-browsers-'));
  mkdirSync(join(folder, 'bin'));
});

afterEach(() => {
  rmSync(folder, { recursive: true, force: true });
});

describe('ci-browsers.sh', () => {
  it('gets the image of the Playwright version this repo installs', () => {
    const { version } = JSON.parse(
      readFileSync(join(root, playwrightFolder, 'package.json'), 'utf8'),
    ) as { version: string };
    const image = `mcr.microsoft.com/playwright:v${version}-resolute`;

    const { status, calls, env } = getBrowsers({ cwd: root });

    expect(status).toBe(0);
    expect(calls).toBe(`pull --quiet ${image}\n`);
    expect(env).toBe(`PLAYWRIGHT_IMAGE=${image}\n`);
  });

  it.each(['1.67.0', '2.0.0', '1.67.0-beta-1763000000000'])(
    'follows an upgrade to %s',
    (version) => {
      installPlaywright(version);

      expect(getBrowsers().env).toBe(
        `PLAYWRIGHT_IMAGE=mcr.microsoft.com/playwright:v${version}-resolute\n`,
      );
    },
  );

  it('says what to change when the image cannot be pulled', () => {
    installPlaywright('9.9.9');

    const { status, stdout, env } = getBrowsers({ dockerExitCode: 1 });

    expect(status).toBe(1);
    expect(stdout).toContain(
      "::error::Could not pull mcr.microsoft.com/playwright:v9.9.9-resolute. If that tag doesn't exist, change the Ubuntu release in scripts/ci-browsers.sh",
    );
    expect(env).toBe('');
  });

  it('fails without pulling anything when Playwright is not installed', () => {
    const { status, calls, env } = getBrowsers();

    expect(status).not.toBe(0);
    expect(calls + env).toBe('');
  });
});

describe('the CI workflow', () => {
  const workflow = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8');

  it('runs the checks, then the whole end-to-end suite in the image the script chose', () => {
    const steps = [
      /^ +- run: pnpm check$/m,
      /^ +run: bash scripts\/ci-browsers\.sh$/m,
      /^ +docker run .*(?:\\\n.*)*"\$PLAYWRIGHT_IMAGE" pnpm test:e2e$/m,
    ].map((step) => workflow.search(step));

    expect(steps).not.toContain(-1);
    expect(steps).toEqual(steps.toSorted((a, b) => a - b));
  });

  it('neither installs browsers or packages nor names an image version of its own', () => {
    expect(workflow).not.toMatch(/playwright install|install-deps|--with-deps|apt-get|apt install/);
    expect(workflow).not.toContain('mcr.microsoft.com/playwright');
  });
});
