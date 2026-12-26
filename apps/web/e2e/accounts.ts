// Signing in with the fake Google, as a player does.
import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { apiExamples } from '../../../packages/contracts/fixtures/index.ts';
import type { Me, Version } from '../../../packages/contracts/src/index.ts';
import type { Answer } from '../../api/dev/fakeGoogle.ts';

export const header = (page: Page) => page.getByRole('banner');
export const signInButton = (page: Page) => header(page).getByRole('link', { name: 'Sign in' });
/** A display name that no other test has. */
export const newName = () => `p${randomUUID().replaceAll('-', '').slice(0, 12)}`;

/** Answers at the fake Google, where the page has to be already. */
export async function answer(page: Page, account: string, how: Answer = 'normal') {
  await expect(page.getByRole('heading', { name: 'Fake Google' })).toBeVisible();
  await page.getByLabel('Account').fill(account);
  await page.getByLabel('Answer').selectOption(how);
  await page.getByRole('button', { name: 'Continue' }).click();
}

/** Signs in as someone new, from the screen that is open. */
export async function signIn(page: Page, account: string = randomUUID()) {
  await signInButton(page).click();
  await answer(page, account);
  await expect(header(page).getByRole('button').first()).toBeVisible();
}

export async function chooseName(page: Page, name: string) {
  await header(page).getByRole('button', { name: 'Choose a name' }).click();
  await page.getByRole('textbox', { name: 'Display name' }).fill(name);
  await page.getByRole('button', { name: 'Save name' }).click();
}

/** What a browser does when the player comes back to a tab. */
export const showAgain = (page: Page) =>
  page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

/** As in a browser that doesn't tell a page about a cookie that another tab changed. */
export const hearNothing = (page: Page) =>
  page.addInitScript(() => {
    Object.defineProperty(window, 'cookieStore', { value: undefined });
  });

/** Signs someone out, and someone else in, in another tab of the same browser. */
export async function changeAccount(page: Page, account: string) {
  const other = await page.context().newPage();
  await other.goto('/leaderboard');
  await header(other).getByRole('button').first().click();
  await other.getByRole('button', { name: 'Sign out' }).click();
  await signIn(other, account);
  await other.close();
}

/**
 * The cookie that says that someone is signed in, for a test that answers for the server. Give those
 * answers first, because an open page asks who it is as soon as the cookie is there.
 */
export const pretendSession = (page: Page, value = 'x') =>
  page
    .context()
    .addCookies([{ name: 'bot-arena-signed-in', value, domain: '127.0.0.1', path: '/' }]);

/** Signs a made-up player in, and answers for the server from the contract's examples. */
export async function pretend(
  page: Page,
  answers: { version?: () => Version | null; me?: Me } = {},
) {
  const [me] = apiExamples.getMe.success;
  await page.route('**/api/me', (route) => route.fulfill({ json: answers.me ?? me }));
  await page.route('**/api/versions/*', async (route) => {
    const version = answers.version?.();
    await (version ? route.fulfill({ json: version }) : route.abort());
  });
  await pretendSession(page);
}
