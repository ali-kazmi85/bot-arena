// Signing in with the fake Google, as a player does.
import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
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
