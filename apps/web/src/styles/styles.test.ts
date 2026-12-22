import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

const src = resolve(import.meta.dirname, '..');
const read = (path: string) => readFileSync(resolve(src, path), 'utf8');

it('names colors in the token file only', () => {
  const files = globSync('**/*.{css,ts,tsx}', { cwd: src }).filter(
    (path) => path !== 'styles/tokens.css' && !path.endsWith('.test.ts'),
  );
  expect(files).toContain('ui/ButtonLink.module.css');
  const colors = files.flatMap((path) =>
    (read(path).match(/#(?:[\da-f]{3,4}){1,2}\b(?=[;'")\s])|\b(?:rgb|hsl|oklch)a?\(/gi) ?? []).map(
      (color) => `${path}: ${color}`,
    ),
  );
  expect(colors).toEqual([]);
});

it('uses only tokens that exist', () => {
  const defined = new Set(read('styles/tokens.css').match(/--[\w-]+(?=:)/g));
  const used = globSync('**/*.{css,tsx}', { cwd: src }).flatMap(
    (path) => read(path).match(/(?<=var\()--[\w-]+/g) ?? [],
  );
  expect(used.filter((name) => !defined.has(name))).toEqual([]);
});

it('has every font file it declares', () => {
  const urls = [...read('styles/fonts.css').matchAll(/url\('([^']+)'\)/g)].map(([, url]) => url);
  expect(urls).toHaveLength(6);
  for (const url of urls) {
    const file = readFileSync(resolve(src, `../public${url}`));
    expect(file.subarray(0, 4).toString()).toBe('wOF2');
  }
});
