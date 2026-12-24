import { expect, test } from '@playwright/test';
import { hasDatabase } from './database.ts';

test('the web app reaches the API on its own origin', async ({ page }) => {
  await page.goto('/');

  const health = await page.evaluate(async () => {
    const response = await fetch('/api/health');
    return { status: response.status, body: (await response.json()) as unknown };
  });

  const database = hasDatabase ? 'ok' : 'not-configured';
  expect(health).toEqual({
    status: 200,
    body: { status: 'ok', commit: null, database, signIn: 'configured' },
  });
});
