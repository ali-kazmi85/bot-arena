import { expect, test } from '@playwright/test';

test('the page loads without errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  await page.goto('/');

  await expect(page).toHaveTitle('Bot Arena');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Script a robot. Watch it fight.',
  );
  expect(errors).toEqual([]);
});
