import { expect, test } from '@playwright/test';

test('the web app reaches the API on its own origin', async ({ page }) => {
  await page.goto('/');

  const health = await page.evaluate(async () => {
    const response = await fetch('/api/health');
    return { status: response.status, body: (await response.json()) as unknown };
  });

  expect(health).toEqual({ status: 200, body: { status: 'ok', commit: null } });
});
