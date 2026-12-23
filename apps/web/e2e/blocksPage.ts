import { resolve } from 'node:path';
import { test as base } from '@playwright/test';
import { build } from 'vite';
import type { BlocksPage } from './blocks/page.ts';

declare global {
  interface Window {
    page: BlocksPage;
  }
}

const folder = resolve(import.meta.dirname, 'blocks');

/** Bundles the page in memory, so that it never is in a build of the game. */
async function bundle(): Promise<{ script: string; style: string }> {
  const result = await build({
    configFile: false,
    root: folder,
    logLevel: 'error',
    publicDir: false,
    build: {
      write: false,
      minify: false,
      // Keeps the paths to the fonts as they are.
      rolldownOptions: {
        input: resolve(folder, 'page.ts'),
        output: { format: 'iife' },
        external: /^\/fonts\//,
      },
    },
  });
  if (!('output' in result)) throw new Error('Expected one bundle.');
  let [script, style] = ['', ''];
  for (const file of result.output) {
    if (file.type === 'chunk') script += file.code;
    else if (file.fileName.endsWith('.css')) style += String(file.source);
  }
  return { script, style };
}

/** `blocks` is a page with a palette and an empty workspace. */
export const test = base.extend<
  { blocksPage: undefined },
  { files: { script: string; style: string } }
>({
  files: [
    // Playwright requires the first argument to be a destructuring pattern.
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      await use(await bundle());
    },
    { scope: 'worker' },
  ],
  blocksPage: [
    async ({ page, files }, use) => {
      await page.route('/blocks-test*', (route) => {
        const { pathname } = new URL(route.request().url());
        if (pathname.endsWith('.js')) {
          return route.fulfill({ contentType: 'text/javascript', body: files.script });
        }
        const body = `<!doctype html><meta charset="utf-8"><title>Blocks</title><style>${files.style}</style><body><script src="/blocks-test.js"></script>`;
        return route.fulfill({ contentType: 'text/html', body });
      });
      await page.goto('/blocks-test');
      await page.evaluate(() => document.fonts.ready);
      await use(undefined);
    },
    { auto: true },
  ],
});
