// Ranked play through the site's own address, until #34 builds its screens.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { hasDatabase } from './database.ts';

test('a submitted version is ranked against the built-in bots and others', async ({ page }) => {
  test.skip(!hasDatabase, 'DATABASE_URL is not set');
  await page.goto('/api/auth/sign-in/google?returnTo=/leaderboard');
  await page.getByLabel('Account').fill(randomUUID());
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL('/leaderboard');

  const ask = (method: string, path: string, body?: unknown) =>
    page.evaluate(
      async ([method, path, body]) => {
        const headers = { 'content-type': 'application/json' };
        const response = await fetch(path, { method, headers, body });
        return (await response.json()) as { id: string; ranking: Record<string, unknown> };
      },
      [method, path, body === undefined ? null : JSON.stringify(body)] as const,
    );
  await ask('PUT', '/api/me/name', { name: `p${randomUUID().slice(0, 8)}` });
  const script = { astVersion: 1, body: [{ id: 1, type: 'shoot' }] };
  const { id, ranking } = await ask('POST', '/api/versions', { botName: 'Shooter', script });
  expect(ranking).toMatchObject({ status: 'ranking' });

  const read = async () => (await ask('GET', `/api/versions/${id}`)).ranking;
  await expect.poll(async () => (await read())['status'], { timeout: 20_000 }).toBe('ranked');
  const { series, matchesPlayed } = (await read()) as { series: unknown[]; matchesPlayed: number };
  // Other tests of this run can have players too.
  expect(series.length).toBeGreaterThanOrEqual(3);
  expect(matchesPlayed).toBe(series.length * 10);
});
