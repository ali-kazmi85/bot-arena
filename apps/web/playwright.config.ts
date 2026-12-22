import { defineConfig, devices } from '@playwright/test';
import { e2ePorts } from './e2e/ports.ts';

const { WEB_PORT, API_PORT } = e2ePorts();
const env = { WEB_PORT: String(WEB_PORT), API_PORT: String(API_PORT) };

// Everything a run writes goes in a folder named after its port, so that runs on different
// ports can share a checkout.
const site = `node_modules/.cache/e2e/${WEB_PORT}`;
const harness = 'harness.spec.ts';

export default defineConfig({
  testDir: 'e2e',
  outputDir: `test-results/${WEB_PORT}`,
  fullyParallel: true,
  forbidOnly: Boolean(process.env['CI']),
  reporter: [
    [process.env['CI'] ? 'github' : 'list'],
    ['html', { open: 'never', outputFolder: `playwright-report/${WEB_PORT}` }],
  ],
  use: { baseURL: `http://127.0.0.1:${WEB_PORT}`, trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', testIgnore: harness, use: devices['Desktop Chrome'] },
    { name: 'firefox', testIgnore: harness, use: devices['Desktop Firefox'] },
    { name: 'webkit', testIgnore: harness, use: devices['Desktop Safari'] },
    // Tests of this setup itself, which start other runs. Those runs leave these tests out, or
    // a mistake here could start runs without end.
    ...(process.env['E2E_NESTED']
      ? []
      : [{ name: 'harness', testMatch: harness, timeout: 120_000 }]),
  ],
  webServer: [
    { name: 'api', command: 'node ../api/src/server.ts', port: API_PORT, env },
    {
      name: 'web',
      command: `vite build --logLevel warn --outDir ${site} && vite preview --outDir ${site}`,
      port: WEB_PORT,
      env,
    },
  ],
});
