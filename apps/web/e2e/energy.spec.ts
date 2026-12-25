// Energy breaks ties since engine 1.1.0 (#90). Every screen with such a match says so, and matches
// that a browser kept from before still open with the result they had.
import { expect, type Page } from '@playwright/test';
import type { PracticeMatch } from '../src/practice/match.ts';
import recorded from '../src/practice/recorded/practice-1.0.0.json' with { type: 'json' };
import { layoutProblems, open, store, textSmallerThan } from './page.ts';
import {
  expectReplay,
  heading,
  opponent,
  panel,
  run,
  seed,
  startTest,
  stopAndShow,
  test,
  textScript,
  timeline,
  view,
} from './practicePage.ts';

test.use({ viewport: { width: 1440, height: 1000 } });

const PREFIX = { match: 'bot-arena:practice:', test: 'bot-arena:starts:' };
const account = (page: Page) => page.locator('[data-part="account"]');
const moments = (page: Page) => page.getByRole('list', { name: 'Key moments' }).getByRole('button');

function kept(story: string) {
  const found = recorded.matches.find((match) => match.story === story);
  if (!found) throw new Error(`There is no match for ${story}.`);
  const { match } = JSON.parse(found.stored) as { match: PracticeMatch };
  const { content } = match.script;
  if (content.type !== 'text') throw new Error('Expected a text script.');
  return { ...match, text: content.text, id: found.key.slice(PREFIX.match.length) };
}

/** What the browser of someone who played before the change has. */
async function storeOld(page: Page) {
  await store(page, {});
  await page.evaluate(
    (entries) => {
      for (const { key, stored } of entries) localStorage.setItem(key, stored);
    },
    [...recorded.matches, recorded.test],
  );
}

for (const { story, name, opponentName, id, turn, before, now, why, moment } of [
  {
    ...{ story: 'null turn-limit more', opponentName: 'Sentry', turn: 200 },
    before: 'You drew with Sentry on turn 200',
    now: 'You beat Sentry on turn 200, with more energy',
    why: 'The turn limit was reached with equal health. You had taken more energy, so you won.',
    moment: 'Turn 200: the turn limit ended the match, you won with more energy',
  },
  {
    ...{ story: 'null destroyed less', opponentName: 'Charger', turn: 44 },
    before: 'You drew with Charger on turn 44',
    now: 'You lost to Charger on turn 44, with less energy',
    why: 'Both bots were destroyed. Charger had taken more energy, so it won.',
    moment:
      'Turn 44: Charger hit you, You hit Charger, both bots were destroyed, Charger won with more energy',
  },
].map((one) => ({ ...one, ...kept(one.story) }))) {
  test(`the same match before and after the change: ${story}`, async ({ page }) => {
    await storeOld(page);
    await open(page, `/replays/practice/${id}`);
    await expect(heading(page)).toHaveText(before);
    await timeline(page).fill(String(turn));
    await expect(account(page)).toContainText('so it’s a draw.');
    await expect(page.getByRole('main')).not.toContainText(/more energy|less energy|equal energy/);

    const match = kept(story);
    await store(page, { a: textScript(name, match.text) });
    await open(page, '/workshop?script=a');
    await expect(panel(page)).toContainText('On equal health, the bot that took more energy wins.');
    await seed(page).fill(match.seed);
    await opponent(page).selectOption(opponentName);
    await run(page).click();
    await expectReplay(page, match.seed);
    await expect(heading(page)).toHaveText(`${name} against ${opponentName}`);
    await expect(page.getByRole('main')).not.toContainText(/more energy|less energy|equal energy/);
    await stopAndShow(page);
    for (const kind of ['2D grid', '3D arena']) {
      await view(page, kind).click();
      await expect(heading(page)).toHaveText(now);
      await expect(moments(page).last()).toHaveAccessibleName(moment);
      await moments(page).last().click();
      await expect(account(page).locator('p').last()).toHaveText(why);
    }
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 800 });
      // The script scrolls to its line again once the window has its new size.
      await expect.poll(() => layoutProblems(page), String(width)).toEqual([]);
    }
    await open(page, '/replays');
    // The newest is first, and the old one of the same start is still a draw.
    const rows = page.getByRole('table', { name: 'Practice matches' }).getByRole('row');
    const how = turn === 200 ? 'at the turn limit' : `on turn ${turn}`;
    await expect(rows.nth(1)).toContainText(
      now.startsWith('You beat') ? `Win ${how}, with more energy` : `Loss ${how}, with less energy`,
    );
    await expect(
      page.locator(`a[href="/replays/practice/${id}"]`).locator('xpath=ancestor::tr'),
    ).toContainText(`Draw ${how}`);
    expect(await layoutProblems(page)).toEqual([]);
  });
}

test('a test of ten starts says how many energy decided, and one from before still opens', async ({
  page,
}) => {
  await storeOld(page);
  const id = recorded.test.key.slice(PREFIX.test.length);
  await open(page, `/replays/practice/${id}-1`);
  await expect(heading(page)).toHaveText('You drew with Sentry on turn 200');

  // Every start of this one is the same, so the results are known.
  const { text, name, seed: start } = kept('null turn-limit more');
  await page.addInitScript((hex) => {
    const bytes = hex.match(/../g)?.map((byte) => parseInt(byte, 16)) ?? [];
    let calls = 0;
    crypto.getRandomValues = <T extends ArrayBufferView | null>(array: T): T => {
      if (array instanceof Uint8Array) {
        for (const index of array.keys()) array[index] = bytes[index % 3] ?? 0;
        // Seeds of a test have to differ, so only the first is the known one.
        if (calls > 0) array[0] = calls;
        calls += 1;
      }
      return array;
    };
  }, start);
  await store(page, { a: textScript(name, text) });
  await open(page, '/workshop?script=a');
  await startTest(page).click();
  const marks = page.getByRole('list', { name: 'Matches of the test' }).getByRole('link');
  await expect(marks).toHaveCount(10);
  const names = await marks.evaluateAll((links) =>
    links.map((link) => link.getAttribute('aria-label') ?? ''),
  );
  const byEnergy = names.filter((label) => /, with (more|less) energy$/.test(label)).length;
  expect(byEnergy).toBeGreaterThan(0);
  await expect(panel(page)).toContainText(
    `Energy decided ${byEnergy} of these: both bots had equal health, and the one that had taken more energy won.`,
  );
  await page.evaluate(() => {
    scrollTo(0, 0);
  });
  expect(await layoutProblems(page)).toEqual([]);
  expect(await textSmallerThan(page, 15)).toEqual([]);
});
