// Opens pages from the production build, with the routing rules that Vercel gets. The other specs
// use Vite's preview server, which has rules of its own.
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { test as base, expect } from '@playwright/test';
import { serveBuild } from '../../vercel/src/serve.ts';

const test = base.extend<{ site: string }>({
  // Playwright requires the first argument to be a destructuring pattern.
  // eslint-disable-next-line no-empty-pattern
  site: async ({}, use, testInfo) => {
    const folder = testInfo.outputPath('build');
    const command = resolve(import.meta.dirname, '../../vercel/src/build.ts');
    // Only these variables, so that it can't be a build that migrates a database.
    const { PATH, HOME } = process.env;
    execFileSync(process.execPath, [command, folder], { env: { PATH, HOME } });
    const server: Server = await serveBuild(folder, 0);
    await use(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
    server.closeAllConnections();
    await once(server.close(), 'close');
  },
});

test('a shared link opens its page, and a refresh keeps it', async ({ page, site }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  for (const [path, title] of [
    ['/workshop?bot=hunter&editor=blocks', 'Hunter'],
    ['/leaderboard', 'Leaderboard'],
    ['/no-such-page', 'not found'],
  ] as const) {
    await page.goto(site + path);
    const heading = page.getByRole('heading', { level: 1 });
    await expect(page.getByRole('main')).toContainText(new RegExp(title, 'i'));
    const text = await heading.innerText();

    await page.reload();
    await expect(heading).toHaveText(text);
    expect(page.url()).toBe(site + path);
  }
  expect(errors).toEqual([]);
});

test('where sign-in isn’t set up, the button says so and practice works', async ({
  page,
  site,
}) => {
  await page.goto(`${site}/workshop?bot=hunter&editor=text`);
  await page.locator('.cm-content').waitFor();
  await page.getByRole('banner').getByRole('link', { name: 'Sign in' }).click();

  const message = page.getByRole('alert');
  await expect(message).toContainText('Signing in isn’t available on this site right now.');
  await expect(message.getByRole('link')).toHaveCount(0);
  await expect(page).toHaveURL(/\/workshop\?script=\w+$/);
  await page.getByRole('button', { name: 'Run match', exact: true }).click();
  await expect(page).toHaveURL(/\/replays\/practice\//);
  await expect(message).toBeHidden();
});

test('where sign-in isn’t set up, a visitor is just signed out, and a player keeps their session', async ({
  page,
  site,
}) => {
  await page.goto(`${site}/replays`);
  const header = page.getByRole('banner');
  await expect(header.getByRole('link', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByRole('main')).toContainText('Sign in to see your ranked matches.');
  await expect(page.getByRole('alert')).toHaveCount(0);

  // From before the settings were lost, for instance.
  const cookies = ['bot-arena-session', 'bot-arena-signed-in'].map((name) => ({
    ...{ name, value: 'x', domain: '127.0.0.1', path: '/' },
    httpOnly: name === 'bot-arena-session',
  }));
  await page.context().addCookies(cookies);
  await page.reload();
  await expect(header.getByText('Your account can’t be reached')).toBeVisible();
  await expect(header.getByRole('link', { name: 'Sign in' })).toHaveCount(0);
  const kept = (await page.context().cookies()).map(({ name }) => name);
  expect(kept.toSorted()).toEqual(cookies.map(({ name }) => name));
});
