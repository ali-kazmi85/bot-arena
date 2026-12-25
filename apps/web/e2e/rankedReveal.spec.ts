// How the results of a submission are turned over, one opponent after the other, and what the page
// keeps secret until then.
import { expect, test, type Page } from '@playwright/test';
import { apiExamples } from '../../../packages/contracts/fixtures/index.ts';
import type { Outcome, Version } from '../../../packages/contracts/src/index.ts';
import { pretend } from './accounts.ts';
import { put } from './challenges.ts';
import { textScript } from './practicePage.ts';
import { arrive, layoutProblems, open, openStill, runUntil, store, stored } from './page.ts';

test.use({ viewport: { width: 1280, height: 720 } });

const [waiting, halfway, ranked, failed] = apiExamples.getVersion.success as [
  ...[Version, Version, Version, Version],
];
if (ranked.ranking.status !== 'ranked') throw new Error('The example has changed');
const { ranking } = ranked;
const address = `/ranked/${ranked.id}`;
const UNSEEN = 'bot-arena:unseen';
const marker = (shown: number, id = ranked.id) => ({
  [UNSEEN]: JSON.stringify({ format: 1, versions: [{ id, shown }] }),
});

const heading = (page: Page) => page.getByRole('heading', { level: 1 });
const main = (page: Page) => page.getByRole('main');
const turned = (page: Page) => page.getByRole('table').getByRole('link');
const faceDown = (page: Page) => page.getByRole('table').getByRole('img');
const showAll = (page: Page) => page.getByRole('button', { name: 'Show all' });
const spoken = (page: Page) => main(page).getByRole('status').first();
const everything = (page: Page) =>
  page.evaluate(() => `${document.title}\n${document.documentElement.outerHTML}`);

const SECRETS =
  /climbed|dropped|stayed|1220|9th|See the leaderboard|leaderboard\?page|\+8\.0|−2\.3/;

/** The same matches with these results from one of them on, and what they then lead to. */
function endsWith(from: number, outcome: Outcome, end: Partial<typeof ranking>): Version {
  let index = 0;
  const points = { win: 1, draw: 0.5, loss: 0 };
  const series = ranking.series.map((one) => {
    const matches = one.matches.map((match) =>
      index++ < from ? match : { id: match.id, outcome, ...(outcome !== 'draw' && energy) },
    );
    const sum = matches.reduce((total, match) => total + points[match.outcome], 0);
    return { ...one, matches, points: sum, ratingChange: outcome === 'win' ? 9 : -9 };
  });
  const won = series.flatMap(({ matches }) => matches).filter((match) => match.outcome === 'win');
  return { ...ranked, ranking: { ...ranking, series, matchesWon: won.length, ...end } };
}
const energy = { byEnergy: true as const };

for (const from of [0, 9, 10, 37, 49]) {
  test(`with ${from} matches turned over, the page tells nothing of the others`, async ({
    page,
  }) => {
    let version = ranked;
    await pretend(page, { version: () => version });
    const pages: string[] = [];
    for (const [outcome, end] of [
      ['win', { ratingAfter: 1290, rank: 1 }],
      ['loss', { ratingAfter: 1100, rank: 31 }],
      ['draw', { ratingAfter: ranking.ratingBefore, rank: 12 }],
    ] as const) {
      version = endsWith(from, outcome, end);
      // It gets there by itself, unless it starts there.
      await put(page, marker(Math.max(0, from - 1)));
      await openStill(page, address);
      await page.clock.runFor(from === 0 ? 0 : 600);
      if (from > 0) await expect(turned(page)).not.toHaveCount(from - 1);
      await put(page, marker(from));
      await openStill(page, address);
      await expect(turned(page)).toHaveCount(from);
      await expect(faceDown(page)).toHaveCount(50 - from);
      pages.push(await everything(page));
      await showAll(page).click();
      await expect(turned(page)).toHaveCount(50);
    }
    expect(pages[1]).toBe(pages[0]);
    expect(pages[2]).toBe(pages[0]);
  });
}

test('a ranking that ends is turned over by opponent, with the rating and the place last', async ({
  page,
}) => {
  let version = halfway;
  await pretend(page, { version: () => version });
  await openStill(page, address);
  await expect(page.getByRole('progressbar')).toBeVisible();
  // What has been played already isn't told either.
  await expect(page.getByRole('table')).toHaveCount(0);
  expect(await everything(page)).not.toMatch(/turned over|Matches so far/);
  await page.evaluate(() => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    new MutationObserver(() => {
      const text = document.documentElement.outerHTML + document.title;
      if (text.includes('not turned over yet')) seen.push(text);
    }).observe(document, {
      ...{ subtree: true, childList: true, characterData: true, attributes: true },
    });
  });
  version = ranked;
  await runUntil(page, async () => (await heading(page).innerText()).startsWith('The results of'));
  await expect(heading(page)).toHaveText('The results of Hunter');
  await expect(page).toHaveTitle('Ranked results · Bot Arena');

  const heard = new Set<string>();
  let counted = '';
  while ((await showAll(page).count()) > 0) {
    heard.add(await spoken(page).innerText());
    counted = await main(page).locator('h1 + p').innerText();
    const before = await turned(page).count();
    await page.clock.runFor(110);
    expect((await turned(page).count()) - before).toBeLessThanOrEqual(1);
  }
  expect(counted).toMatch(/ so far\. 1 of 50 matches left\.$/);
  const names = ranking.series.map(({ opponent }) => opponent.name);
  // The last opponent is said together with how it ended.
  expect(
    [...heard].filter((text) => text.startsWith('Against')).map((text) => text.split(/[ :]/)[1]),
  ).toEqual(names.slice(0, -1));
  await expect(heading(page)).toHaveText('Hunter climbed to 1220');
  await expect(spoken(page)).toHaveText('The ranking is done. Hunter climbed to 1220.');
  await expect(main(page)).toContainText('28 wins, 6 draws, 16 losses in 50 matches');
  await expect(main(page)).toContainText('puts you in 9th place');
  const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
  expect(seen.length).toBeGreaterThanOrEqual(50);
  expect(seen.filter((text) => SECRETS.test(text)).map((text) => SECRETS.exec(text)?.[0])).toEqual(
    [],
  );

  // Now it's known, so it's there at once from here on.
  expect(await stored(page)).not.toHaveProperty(UNSEEN);
  await openStill(page, address);
  await expect(heading(page)).toHaveText('Hunter climbed to 1220');
  await expect(turned(page)).toHaveCount(50);
  await expect(spoken(page)).toHaveText('');
});

test('“Show all” ends it at once, with the keyboard too', async ({ page }) => {
  await pretend(page, { version: () => ranked });
  await put(page, marker(13));
  await openStill(page, address);
  await expect(turned(page)).toHaveCount(13);
  await expect(page.getByRole('row').nth(1).getByRole('cell').nth(2)).toHaveText(/ of 10$/);
  await expect(page.getByRole('row').nth(2).getByRole('cell').nth(2)).toHaveText('–Not known yet');
  await expect(page.getByRole('row').nth(1).getByRole('cell').nth(3)).toHaveText('–Not known yet');
  expect(await layoutProblems(page)).toEqual([]);
  await showAll(page).focus();
  await page.keyboard.press('Enter');
  await expect(heading(page)).toHaveText('Hunter climbed to 1220');
  await expect(heading(page)).toBeFocused();
  await expect(turned(page)).toHaveCount(50);
  await expect(spoken(page)).toHaveText('The ranking is done. Hunter climbed to 1220.');
  await page.clock.runFor(5000);
  await expect(turned(page)).toHaveCount(50);
});

test('a second click on “Show all” doesn’t lead away', async ({ page }) => {
  await pretend(page, { version: () => ranked });
  await put(page, marker(0));
  await openStill(page, address);
  await showAll(page).dblclick();
  await expect(heading(page)).toHaveText('Hunter climbed to 1220');
  await expect(page).toHaveURL(address);
});

test('leaving, a reload and Back go on from the match that was reached', async ({ page }) => {
  await pretend(page, { version: () => ranked });
  await put(page, marker(20));
  await openStill(page, address);
  await page.clock.runFor(600);
  await expect(turned(page)).toHaveCount(21);
  await page.getByRole('link', { name: 'Replays' }).click();
  await arrive(page, 'Replays');
  await page.clock.runFor(10_000);
  await page.goBack();
  await arrive(page, 'The results of');
  await expect(turned(page)).toHaveCount(21);
  await openStill(page, address);
  await expect(turned(page)).toHaveCount(21);
  await page.clock.runFor(110);
  await expect(turned(page)).toHaveCount(22);
});

test('results that were seen, or that nothing is known about, are there at once', async ({
  page,
}) => {
  await pretend(page, { version: () => ranked });
  for (const entries of [
    {},
    marker(50),
    marker(3, 'another'),
    { [UNSEEN]: '{"format":1' },
    { [UNSEEN]: `{"format":1,"versions":[{"id":"${ranked.id}","shown":-1}]}` },
  ]) {
    await put(page, entries);
    await open(page, address);
    await expect(heading(page)).toHaveText('Hunter climbed to 1220');
    await expect(showAll(page)).toHaveCount(0);
  }
});

test('results that are ready before the page asks are turned over too', async ({ page }) => {
  await pretend(page, { version: () => ranked });
  await page.route('**/api/versions', (route) =>
    route.fulfill({ status: 201, json: { ...waiting, id: ranked.id } }),
  );
  await store(page, { a: textScript('Hunter', 'loop { shoot }') });
  await open(page, '/workshop/submit?script=a');
  await page.getByRole('button', { name: 'Submit to ranked play' }).click();
  await expect(page).toHaveURL(address);
  await expect(heading(page)).toHaveText('The results of Hunter');
  await expect(showAll(page)).toBeVisible();
});

test('with less motion, new results are there at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // The clock stands still, so nothing here waited for it.
  await pretend(page, { version: () => ranked });
  await put(page, marker(0));
  await openStill(page, address);
  await expect(turned(page)).toHaveCount(50);
  await expect(heading(page)).toHaveText('Hunter climbed to 1220');
  await page.clock.resume();
  await page.unrouteAll();
  await put(page, {});
  let version = halfway;
  await pretend(page, { version: () => version });
  await open(page, address);
  await expect(page.getByRole('progressbar')).toBeVisible();
  version = ranked;
  await expect(heading(page)).toHaveText('Hunter climbed to 1220');
  await expect(turned(page)).toHaveCount(50);
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  await expect(spoken(page)).toHaveText('The ranking is done. Hunter climbed to 1220.');
});

test('a ranking that stopped counts what it has, and only the rest is new after a retry', async ({
  page,
}) => {
  let version = failed;
  await pretend(page, { version: () => version });
  await page.route('**/retry', (route) => {
    version = halfway;
    return route.fulfill({ json: halfway });
  });
  await open(page, address);
  const played = failed.ranking.series.flatMap(({ matches }) => matches);
  expect(played.length).toBeGreaterThan(0);
  await expect(main(page)).toContainText(/\d+ wins?, \d+ draws?, \d+ loss(es)?\./);
  const said = await main(page)
    .getByText(/^\d+ wins?, \d+ draws?, \d+ loss(es)?\.$/)
    .innerText();
  const [win = 0, draw = 0, loss = 0] = (said.match(/\d+/g) ?? []).map(Number);
  expect(win + draw + loss).toBe(played.length);
  await expect(turned(page)).toHaveCount(played.length);
  await page.clock.install();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('progressbar')).toBeVisible();
  await page.clock.pauseAt(Date.now() + 60_000);
  version = ranked;
  await runUntil(page, async () => (await showAll(page).count()) > 0);
  expect(await turned(page).count()).toBeGreaterThanOrEqual(played.length);
  expect(await turned(page).count()).toBeLessThan(played.length + 5);
});
