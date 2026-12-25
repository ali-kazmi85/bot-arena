// How the results of a submission are turned over, one opponent after the other, and what the page
// keeps secret until then.
import { expect, test, type Page } from '@playwright/test';
import { apiExamples } from '../../../packages/contracts/fixtures/index.ts';
import type { MatchList, Me, Outcome, Version } from '../../../packages/contracts/src/index.ts';
import { pretend, pretendSession } from './accounts.ts';
import { put } from './challenges.ts';
import { textScript } from './practicePage.ts';
import { arrive, boxOf, layoutProblems, open, openStill, runUntil, store, stored } from './page.ts';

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

for (const from of [0, 9, 10, 37, 49, 50]) {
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

  // A pause for the last square, before the rating.
  const heard: { text: string; at: number }[] = [];
  let waited = 0;
  let last = 0;
  let counted = '';
  while ((await showAll(page).count()) > 0) {
    const text = await spoken(page).innerText();
    if (heard.at(-1)?.text !== text) heard.push({ text, at: waited });
    waited += 110;
    if ((await turned(page).count()) < 50) last = waited;
    counted = await main(page).locator('h1 + p').innerText();
    const before = await turned(page).count();
    await page.clock.runFor(110);
    expect((await turned(page).count()) - before).toBeLessThanOrEqual(1);
  }
  expect(counted).toBe('28 wins, 6 draws, 16 losses. Your rating comes next…');
  expect(waited - last).toBeGreaterThan(1000);
  // Slow enough for speech.
  expect(heard.map(({ text }) => text)).toEqual([
    'Turning over 50 matches.',
    'After 3 of 5 opponents: 16 wins, 3 draws, 11 losses.',
  ]);
  expect(heard[1]?.at).toBeGreaterThan(3000);
  expect(waited - (heard[1]?.at ?? 0)).toBeGreaterThan(3000);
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

test('nothing moves at the end, whatever the name is and however long the texts are', async ({
  page,
}) => {
  const long = { ratingBefore: 1200, ratingAfter: 1187, rank: 1021 };
  let version: Version = ranked;
  await pretend(page, { version: () => version });
  for (const [width, height] of [
    [1280, 720],
    [1024, 720],
    [390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const botName of ['Hunter', 'A bot with a longer name', 'W'.repeat(40)]) {
      version = { ...endsWith(37, 'win', long), botName };
      await put(page, marker(0));
      await openStill(page, address);
      // From the top of the page, wherever the window is.
      const places = () =>
        page.evaluate(() =>
          ['table', 'tbody li > *', 'tr:last-child li:last-child > *'].flatMap((name) => {
            const box = document.querySelector(name)?.getBoundingClientRect();
            const { x = NaN, y = NaN, width = NaN } = box ?? {};
            return [x, y + scrollY, width].map(Math.round);
          }),
        );
      const before = await places();
      await put(page, marker(49));
      await openStill(page, address);
      expect(await places(), `${botName} at ${width}, before the last`).toEqual(before);
      await runUntil(page, async () => (await showAll(page).count()) === 0);
      await expect(main(page)).toContainText('Energy decided');
      expect(await places(), `${botName} at ${width}, at the end`).toEqual(before);
      await page.evaluate(() => {
        scrollTo({ top: 0, behavior: 'instant' });
      });
      expect(await layoutProblems(page)).toEqual([]);
    }
  }
});

test('on a phone, the page follows the opponents, and then shows the rating', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await pretend(page, { version: () => ranked });
  await put(page, marker(0));
  await openStill(page, address);
  for (let opponent = 1; opponent <= 5; opponent += 1) {
    await runUntil(page, async () => (await turned(page).count()) > (opponent - 1) * 10);
    await expect(page.getByRole('row').nth(opponent)).toBeInViewport({ ratio: 1 });
  }
  await expect(heading(page)).not.toBeInViewport();
  await runUntil(page, async () => (await showAll(page).count()) === 0);
  await expect(heading(page)).toHaveText('Hunter climbed to 1220');
  // The way there takes a moment.
  await page.clock.runFor(500);
  await expect(heading(page)).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => scrollY)).toBe(0);

  // After a reload, it goes to the opponent that it's at, and on from there.
  await put(page, marker(32));
  await openStill(page, address);
  await page.clock.runFor(500);
  await expect(page.getByRole('row').nth(4)).toBeInViewport({ ratio: 1 });
  await page.reload();
  await runUntil(page, async () => (await turned(page).count()) > 40);
  await expect(page.getByRole('row').nth(5)).toBeInViewport({ ratio: 1 });
});

for (const [where, delta] of [
  ['to the top', -5000],
  ['down', 5000],
] as const) {
  test(`once the player scrolls ${where}, a reveal leaves the page where it is`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await pretend(page, { version: () => ranked });
    await put(page, marker(9));
    await openStill(page, address);
    await runUntil(page, async () => (await turned(page).count()) > 13);
    const place = () => page.evaluate(() => scrollY);
    await page.mouse.move(200, 400);
    await page.mouse.wheel(0, delta);
    const end = delta < 0 ? heading(page) : page.getByRole('row').nth(5);
    await expect(end).toBeInViewport({ ratio: 1 });
    // The wheel has done all of its scrolling by then.
    await expect
      .poll(() =>
        page.evaluate(() => {
          const last = document.documentElement.scrollHeight - innerHeight;
          return scrollY === 0 || Math.abs(last - scrollY) < 1;
        }),
      )
      .toBe(true);
    const before = await place();
    for (const count of [21, 31, 41]) {
      await runUntil(page, async () => (await turned(page).count()) >= count);
      expect(await place()).toBe(before);
    }
    await runUntil(page, async () => (await showAll(page).count()) === 0);
    await expect(heading(page)).toHaveText('Hunter climbed to 1220');
    // Long enough for the page to scroll, if it did.
    await page.clock.runFor(500);
    await expect(end).toBeInViewport({ ratio: 1 });
    expect(await place()).toBe(before);
  });
}

test('a player who doesn’t scroll is followed and taken to the rating in real time', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await pretend(page, { version: () => ranked });
  await put(page, marker(35));
  await page.addInitScript(() => {
    addEventListener('scroll', () => {
      const { dataset } = document.documentElement;
      dataset.furthest = String(Math.max(scrollY, Number(dataset.furthest ?? 0)));
    });
  });
  await open(page, address);
  await expect(heading(page)).toHaveText('Hunter climbed to 1220');
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  // It got to the last opponent on the way. A slow computer could miss that moment.
  const { y, height } = await boxOf(page.getByRole('row').nth(5));
  const furthest = await page.evaluate(() => Number(document.documentElement.dataset.furthest));
  expect(furthest).toBeGreaterThanOrEqual(y + height - 844);
});

for (const how of ['the wheel', 'a key', 'a swipe', 'a link'] as const) {
  test(`while the page scrolls, ${how} goes where it would without that`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await pretend(page, { version: () => ranked });
    // From the first opponent on, so that there are more to scroll to, however slow the computer is.
    await put(page, marker(0));
    // On a clock that runs, since the browser scrolls for the player meanwhile.
    await open(page, address);
    const place = () => page.evaluate(() => scrollY);
    await page.mouse.move(200, 400);
    // The page is on its way to this opponent or to the next one.
    const before = await place();
    await page.waitForFunction((from) => scrollY > from + 1, before);
    if (how === 'the wheel') await page.mouse.wheel(0, -5000);
    else if (how === 'a key') await page.keyboard.press('Home');
    else if (how === 'a link') {
      await page.evaluate(() => {
        scrollTo(0, 0);
      });
    } else {
      const devtools = await page.context().newCDPSession(page);
      const swipe = { x: 200, y: 300, yDistance: 2000, speed: 8000 };
      await devtools.send('Input.synthesizeScrollGesture', swipe);
    }
    await expect.poll(place).toBe(0);
    for (const count of [31, 41]) {
      await expect.poll(() => turned(page).count()).toBeGreaterThanOrEqual(count);
      expect(await place()).toBe(0);
    }
  });
}

for (const who of ['the same player', 'someone else'] as const) {
  test(`leaving before a submission is answered, with ${who} signed in then`, async ({ page }) => {
    const isSame = who === 'the same player';
    await pretend(page, { version: () => ranked, me: owner });
    await serveMatches(page, () => ranked, owner);
    const held = Promise.withResolvers<undefined>();
    let answered = 0;
    await page.route('**/api/versions', async (route) => {
      await held.promise;
      await route.fulfill({ status: 201, json: { ...waiting, id: ranked.id } });
      answered += 1;
    });
    await store(page, { a: textScript('Mine', 'loop { shoot }') });
    await open(page, '/workshop/submit?script=a');
    const sent = page.waitForRequest((request) => request.method() === 'POST');
    await page.getByRole('button', { name: 'Submit to ranked play' }).click();
    await sent;
    await page.getByRole('link', { name: 'Replays' }).click();
    await expect(heading(page)).toHaveText('Replays');
    // The server has them already, and only its answer is late.
    await expect(rows(page)).toHaveCount(20);
    await expect(hidden(page)).toHaveCount(0);
    if (!isSame) await pretendSession(page, 'y');
    const response = page.waitForResponse((one) => one.request().method() === 'POST');
    held.resolve(undefined);
    await (await response).finished();
    await expect.poll(() => answered).toBe(1);
    if (isSame) {
      await expect.poll(() => stored(page)).toHaveProperty(UNSEEN, marker(0)[UNSEEN]);
      // The list that is open checks again.
      await expect(hidden(page)).toHaveCount(19);
    }
    await page.getByRole('link', { name: 'Replays' }).click();
    await expect(rows(page)).toHaveCount(20);
    await expect(hidden(page)).toHaveCount(isSame ? 19 : 0);
    if (!isSame) expect(await stored(page)).not.toHaveProperty(UNSEEN);
  });
}

/** The player's list, with the matches of this version and an older one that they've seen. */
async function serveMatches(page: Page, version: () => Version, me: Me) {
  const older = {
    ...ranked.ranking.series[0]?.matches[0],
    id: '00000000-0000-4000-8000-00000000abcd',
  };
  await page.route('**/api/matches?*', (route) => {
    const { series } = version().ranking;
    const rows = series.flatMap(({ opponent, matches }) =>
      matches.map((match) => ({ ...match, opponent })),
    );
    const list = {
      matches: [...rows.reverse().slice(0, 19), { ...rows[0], ...older }].map((row, index) => ({
        ...{ id: row.id, opponent: row.opponent, outcome: row.outcome, bot: 'A' },
        playedAt: new Date(Date.UTC(2026, 11, 22, 12) - index * 1000).toISOString(),
        ...(row.outcome === 'draw'
          ? { reason: 'turn-limit', turns: 200 }
          : { reason: 'destroyed', turns: row.outcome === 'win' ? 20 : 30 }),
      })),
      more: false,
    } as MatchList;
    const isTheirs = new URL(route.request().url()).searchParams.get('player') === me.id;
    return route.fulfill({ json: isTheirs ? list : { matches: [], more: false } });
  });
}
const player = apiExamples.getMe.success.find(({ activeVersion }) => activeVersion) as Me;
const owner: Me = {
  ...player,
  activeVersion: { id: ranked.id, number: 1, botName: 'Hunter', status: 'ranked' },
};
const rows = (page: Page) =>
  page
    .getByRole('table', { name: 'Ranked matches' })
    .getByRole('row')
    .filter({
      has: page.getByRole('cell'),
    });
const hidden = (page: Page) => rows(page).filter({ hasText: 'Not turned over yet' });

for (const [path, shown] of [
  ['/replays', 0],
  ['/replays', 45],
  ['/workshop/submit?script=a', 20],
] as const) {
  test(`${path} tells nothing of a reveal at match ${shown}`, async ({ page }) => {
    let version = ranked;
    await pretend(page, { version: () => version, me: owner });
    await serveMatches(page, () => version, owner);
    await store(page, { a: textScript('Hunter', 'loop { shoot }') });
    const pages: string[] = [];
    for (const [outcome, end] of [
      ['win', { ratingAfter: 1290, rank: 1 }],
      ['loss', { ratingAfter: 1100, rank: 31 }],
      ['draw', { ratingAfter: ranking.ratingBefore, rank: 12 }],
    ] as const) {
      version = endsWith(shown, outcome, end);
      await put(page, marker(shown));
      await openStill(page, path);
      const link = page
        .getByRole('main')
        .getByRole('link', { name: /^Turn over/ })
        .first();
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute('href', address);
      if (path === '/replays') await expect(hidden(page)).toHaveCount(Math.min(19, 50 - shown));
      expect(await layoutProblems(page)).toEqual([]);
      pages.push(await everything(page));
    }
    expect(pages[1]).toBe(pages[0]);
    expect(pages[2]).toBe(pages[0]);
  });
}

test('the Replays page has the results as soon as they’re turned over, here or elsewhere', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await pretend(page, { version: () => ranked, me: owner });
  await serveMatches(page, () => ranked, owner);
  await put(page, marker(45));
  await openStill(page, '/replays');
  await expect(rows(page)).toHaveCount(20);
  await expect(hidden(page)).toHaveCount(5);
  // The older version's match, and those that were turned over.
  await expect(rows(page).last()).toContainText('Win on turn 20');
  await expect(rows(page).nth(5)).toContainText(/(Win|Draw|Loss) /);
  expect(await layoutProblems(page)).toEqual([]);
  // Another window goes on with it.
  const elsewhere = await page.context().newPage();
  await elsewhere.goto('/fonts/barlow-OFL.txt');
  const set = (value: string | null) =>
    elsewhere.evaluate(
      ([key, text]) => {
        if (text === null) localStorage.removeItem(key);
        else localStorage.setItem(key, text);
      },
      [UNSEEN, value] as const,
    );
  await set(marker(48)[UNSEEN]);
  await expect(hidden(page)).toHaveCount(2);
  await hidden(page).first().getByRole('link', { name: 'Turn over' }).click();
  await arrive(page, 'The results of');
  await showAll(page).click();
  await expect(heading(page)).toHaveText('Hunter climbed to 1220');
  await page.goBack();
  await arrive(page, 'Replays');
  await runUntil(page, async () => (await rows(page).count()) > 0);
  await expect(hidden(page)).toHaveCount(0);
  await elsewhere.close();
  // Another browser has no note of them, so they're all there.
  await put(page, {});
  await page.evaluate(() => {
    localStorage.clear();
  });
  await openStill(page, '/replays');
  await expect(rows(page)).toHaveCount(20);
  await expect(hidden(page)).toHaveCount(0);
});

test('results are neither told nor hidden for good if the server can’t say whose they are', async ({
  page,
}) => {
  let answer: { status: number; json: object } | null = {
    status: 500,
    json: { error: 'internal' },
  };
  await pretend(page, { me: owner });
  await serveMatches(page, () => ranked, owner);
  await page.route('**/api/versions/*', (route) =>
    route.fulfill(answer ?? { status: 200, json: ranked }),
  );
  await put(page, marker(0));
  await open(page, '/replays');
  await expect(main(page).getByRole('alert')).toContainText('so your list can’t be shown');
  await expect(main(page)).not.toContainText(/on turn/);
  answer = null;
  await main(page).getByRole('button', { name: 'Try again' }).click();
  await expect(hidden(page)).toHaveCount(19);
  // The note is of whoever used this browser before.
  answer = { status: 404, json: { error: 'not-found' } };
  await open(page, '/replays');
  await expect(rows(page)).toHaveCount(20);
  await expect(hidden(page)).toHaveCount(0);
  await expect(main(page).getByRole('link', { name: /^Turn over/ })).toHaveCount(0);
});

test('“Show all” in one window isn’t undone by another that is still turning over', async ({
  page,
}) => {
  await pretend(page, { version: () => ranked });
  await put(page, marker(20));
  // It doesn't hear of the other window in time.
  await page.addInitScript(() => {
    window.addEventListener(
      'storage',
      (event) => {
        event.stopImmediatePropagation();
      },
      true,
    );
  });
  await openStill(page, address);
  await expect(turned(page)).toHaveCount(20);
  const other = await page.context().newPage();
  await other.goto('/fonts/barlow-OFL.txt');
  await other.evaluate((key) => {
    localStorage.removeItem(key);
  }, UNSEEN);
  await other.close();
  await page.clock.runFor(600);
  await expect(heading(page)).toHaveText('Hunter climbed to 1220');
  expect(await stored(page)).not.toHaveProperty(UNSEEN);
});
