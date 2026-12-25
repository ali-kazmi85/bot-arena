import { readFileSync } from 'node:fs';

const guide = readFileSync(new URL('../../../docs/production.md', import.meta.url), 'utf8');
const [, section = ''] = guide.split("\n## If signing in doesn't work\n");

/** What the first cell of each row names in backticks. A row can start with `at Google:`. */
const rows = section
  .split('\n')
  .filter((line) => line.startsWith('| `'))
  .map((line) => {
    const cell = line.slice(2, line.indexOf(' | '));
    const names = Array.from(cell.matchAll(/`([^`]+)`/g), ([, name = '']) => name);
    const [first = ''] = names;
    const where = /^(at Google|here):$/.exec(first)?.[1];
    return { cell, names: where ? names.slice(1).map((name) => `${where}: ${name}`) : names };
  });

/**
 * The rows of docs/production.md that name this reason for a failed sign-in. A name that ends in `_`
 * stands for every code that starts with it.
 */
export const explained = (reason: string): string[] =>
  rows
    .filter(({ names }) =>
      names.some((name) => name === reason || (name.endsWith('_') && reason.startsWith(name))),
    )
    .map(({ cell }) => cell);
