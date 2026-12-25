// The same bots and seed give the same bytes in this browser and in the command-line match runner.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { generatedMatches } from '../../../packages/engine/test/generated.ts';
import { run } from '../../../packages/match-cli/src/cli.ts';
import { builtInBots, builtInPrograms, formatProgram } from '../../../packages/script/src/index.ts';
import { layOut, randomFrom, wordsOf } from '../../../packages/script/test/helpers.ts';
import type { PracticeMatch } from '../src/practice/match.ts';
import { textOf } from '../src/scripts/content.ts';
import { MATCH_PREFIX } from '../src/practice/store.ts';
import type { Match, PracticePage } from './practice/page.ts';
import { open, stored } from './page.ts';
import { bundle, openTestPage } from './testPage.ts';

declare global {
  interface Window {
    practice: PracticePage;
  }
}

const COUNT = 120;

/** What a player could run, half of it as blocks and half as text, against each opponent in turn. */
const matches = generatedMatches
  .filter(({ scripts }) => {
    const { bytes } = formatProgram(scripts.A);
    return scripts.A.body.length > 0 && bytes < 3000;
  })
  .slice(0, COUNT)
  .map(({ seed, scripts }, index): Match => {
    const opponent = builtInBots[index % 3]?.id ?? 'sentry';
    // Every fifth one is an untouched built-in bot, as both kinds of script.
    const builtIn = builtInBots[(index / 5) % 3];
    if (index % 2 === 0) {
      const text = builtIn?.text ?? layOut(wordsOf(scripts.A.body), randomFrom(index));
      return { seed, opponent, content: { type: 'text', text } };
    }
    const program = builtIn ? builtInPrograms[builtIn.id] : scripts.A;
    return { seed, opponent, content: { type: 'blocks', program } };
  });

/** The log that `pnpm match play` writes, as bytes. */
async function logFromRunner(folder: string, { seed, opponent, content }: Match) {
  mkdirSync(folder, { recursive: true });
  const files = { A: `${folder}/a.txt`, B: `${folder}/b.txt`, log: `${folder}/log.json` };
  writeFileSync(files.A, textOf(content));
  writeFileSync(files.B, builtInBots.find(({ id }) => id === opponent)?.text ?? '');
  await run(['play', files.A, files.B, '--seed', seed, '--log', files.log, '--force']);
  return readFileSync(files.log);
}

// The runner prints each result.
const { log: print, error: printError } = console;
test.beforeEach(() => {
  console.log = console.error = () => undefined;
});
test.afterEach(() => {
  Object.assign(console, { log: print, error: printError });
});

test(`${COUNT} matches on different seeds, from blocks and from text`, async ({ page }, info) => {
  expect(new Set(matches.map(({ seed }) => seed)).size).toBe(COUNT);
  await openTestPage(page, '/practice-test', await bundle('practice/page.ts'));
  const logs = await page.evaluate((given) => window.practice.play(given), matches);
  expect(logs).toHaveLength(COUNT);
  const ends = new Set<string>();
  for (const [index, match] of matches.entries()) {
    const expected = await logFromRunner(info.outputPath(), match);
    const isSame = Buffer.from(logs[index] ?? '', 'utf8').equals(expected);
    expect(isSame, `match ${index}: ${JSON.stringify(match)}`).toBe(true);
    ends.add(
      /"reason":"([\w-]+)","turns":\d+,"winner":("?\w+"?)/
        .exec(logs[index] ?? '')
        ?.slice(1)
        .join(' ') ?? 'unknown',
    );
  }
  // Wins and losses, and matches that last to the end, are among them.
  expect([...ends].sort()).toEqual(
    expect.arrayContaining(['destroyed "A"', 'destroyed "B"', 'turn-limit "B"', 'turn-limit null']),
  );
});

for (const editor of ['blocks', 'text']) {
  test(`a match run from the ${editor} editor has the runner’s log`, async ({ page }, info) => {
    await open(page, `/workshop?bot=hunter&editor=${editor}`);
    await page.getByRole('textbox', { name: 'Seed' }).fill('00beef');
    await page.getByRole('combobox', { name: 'Opponent' }).selectOption('Charger');
    await page.getByRole('button', { name: 'Run match', exact: true }).click();
    await expect(page.getByText('Practice match, seed 00beef')).toBeVisible();
    const kept = Object.entries(await stored(page)).find(([key]) => key.startsWith(MATCH_PREFIX));
    const { match } = JSON.parse(kept?.[1] ?? '') as { match: PracticeMatch };
    const text = builtInBots[2].text;
    const expected = await logFromRunner(info.outputPath(), {
      seed: '00beef',
      opponent: 'charger',
      content: { type: 'text', text },
    });
    await openTestPage(page, '/practice-test', await bundle('practice/page.ts'));
    const log = await page.evaluate((played) => window.practice.watch(played), match);
    expect(Buffer.from(log ?? '', 'utf8').equals(expected)).toBe(true);
  });
}
