import { dirname, resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { build } from 'vite';

export interface PageFiles {
  script: string;
  style: string;
}

/**
 * Bundles a page that shows one part of the game on its own, for tests. It stays in memory, so it
 * never is in a build of the game. `entry` is the page's script, in this folder.
 */
export async function bundle(entry: string): Promise<PageFiles> {
  const input = resolve(import.meta.dirname, entry);
  const result = await build({
    configFile: false,
    root: dirname(input),
    logLevel: 'error',
    publicDir: false,
    build: {
      write: false,
      minify: false,
      // Keeps the paths to the fonts as they are.
      rolldownOptions: {
        input,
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

/** Opens the page at `address`, beside the game's own files. */
export async function openTestPage(page: Page, address: string, files: PageFiles) {
  await page.route(`${address}*`, (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname.endsWith('.js')) {
      return route.fulfill({ contentType: 'text/javascript', body: files.script });
    }
    const body = `<!doctype html><meta charset="utf-8"><title>Test</title><style>${files.style}</style><body><script src="${address}.js"></script>`;
    return route.fulfill({ contentType: 'text/html', body });
  });
  await page.goto(address);
  // All of them now, or the first texts would be measured in another font.
  await page.evaluate(() => Promise.all([...document.fonts].map((font) => font.load())));
}
