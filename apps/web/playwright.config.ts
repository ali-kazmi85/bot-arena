import { defineConfig, devices } from '@playwright/test';
import { newDatabaseName } from '../api/test/database.ts';
import { e2ePorts } from './e2e/ports.ts';

const { WEB_PORT, API_PORT } = e2ePorts();
const env = { WEB_PORT: String(WEB_PORT), API_PORT: String(API_PORT) };

// Everything a run writes goes in a folder named after its port, so that runs on different
// ports can share a checkout.
const site = `node_modules/.cache/e2e/${WEB_PORT}`;
const harness = 'harness.spec.ts';

// Chromium only until #36, so that runs are quick. `E2E_BROWSERS=all` runs all three.
const browsers = process.env['E2E_BROWSERS'] ?? '';
if (!['', 'all'].includes(browsers)) {
  throw new Error(
    `E2E_BROWSERS must be "all", or unset for Chromium only, but it is "${browsers}".`,
  );
}

// Playwright stops its servers on SIGINT only. Other signals would end it and leave them running
// with the ports held. Workers load this file too, but the main process owns the servers.
if (process.env['TEST_WORKER_INDEX'] === undefined) {
  // The API and the workers get it from here. A new name each time, so that runs can't meet.
  process.env['E2E_DATABASE'] = newDatabaseName();
  for (const signal of ['SIGTERM', 'SIGHUP'] as const) {
    // Not `once`: that would let a repeated signal end the process before the servers stop.
    process.on(signal, () => process.kill(process.pid, 'SIGINT'));
  }
}

export default defineConfig({
  testDir: 'e2e',
  outputDir: `test-results/${WEB_PORT}`,
  fullyParallel: true,
  // Both are for a hang, not for speed. On a busy machine, drawing in 3D takes many times as long.
  timeout: 90_000,
  expect: { timeout: 10_000 },
  forbidOnly: Boolean(process.env['CI']),
  reporter: [
    [process.env['CI'] ? 'github' : 'list'],
    ['html', { open: 'never', outputFolder: `playwright-report/${WEB_PORT}` }],
  ],
  use: { baseURL: `http://127.0.0.1:${WEB_PORT}`, trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', testIgnore: harness, use: devices['Desktop Chrome'] },
    ...(browsers === 'all'
      ? [
          { name: 'firefox', testIgnore: harness, use: devices['Desktop Firefox'] },
          { name: 'webkit', testIgnore: harness, use: devices['Desktop Safari'] },
        ]
      : []),
    // Tests of this setup itself, which start other runs. Those runs leave these tests out, or
    // a mistake here could start runs without end.
    ...(process.env['E2E_NESTED']
      ? []
      : [{ name: 'harness', testMatch: harness, timeout: 120_000 }]),
  ],
  webServer: [
    {
      name: 'api',
      command: 'node e2e/api.ts',
      port: API_PORT,
      env,
      // Time to remove its database.
      gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
    },
    {
      name: 'web',
      command: `vite build --logLevel warn --outDir ${site} && vite preview --outDir ${site}`,
      port: WEB_PORT,
      env,
    },
  ],
});
