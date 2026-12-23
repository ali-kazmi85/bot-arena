import { test as base } from '@playwright/test';
import type { BlocksPage } from './blocks/page.ts';
import { bundle, openTestPage, type PageFiles } from './testPage.ts';

declare global {
  interface Window {
    page: BlocksPage;
  }
}

/** `blocks` is a page with a palette and an empty workspace. */
export const test = base.extend<{ blocksPage: undefined }, { files: PageFiles }>({
  files: [
    // Playwright requires the first argument to be a destructuring pattern.
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      await use(await bundle('blocks/page.ts'));
    },
    { scope: 'worker' },
  ],
  blocksPage: [
    async ({ page, files }, use) => {
      await openTestPage(page, '/blocks-test', files);
      await use(undefined);
    },
    { auto: true },
  ],
});
