// The ladder of rivals: who is on it, how a challenge goes, and what it keeps secret.
import { expect, type Page } from '@playwright/test';
import { builtInBots, rivals } from '../../../packages/script/src/index.ts';
import {
  CHALLENGE_KEY,
  challenge,
  fixSeeds,
  linesOf,
  mine,
  playedChallenge,
  progress,
  PROGRESS_KEY,
  put,
  RIVALS,
  WAITING,
} from './challenges.ts';
import {
  arrive,
  boxOf,
  layoutProblems,
  open,
  openStill,
  runUntil,
  store,
  stored,
  textSmallerThan,
} from './page.ts';
import {
  code,
  elsewhere,
  expectReplay,
  fill,
  heading,
  opponent,
  panel,
  press,
  run,
  seed,
  startTest,
  test,
  textScript,
  view,
} from './practicePage.ts';

test.use({ viewport: { width: 1280, height: 720 } });

const cards = (page: Page) =>
  page
    .getByRole('list', { name: 'Rivals' })
    .getByRole('listitem')
    .filter({ has: page.locator('h2') });
const take = (page: Page, name: string) =>
  page.getByRole('button', { name: new RegExp(`^Challenge ${name}`) });
const squares = (page: Page) =>
  page.getByRole('list', { name: 'Matches of the challenge' }).getByRole('listitem');
const turned = (page: Page) => squares(page).getByRole('link');
const count = (page: Page) => page.getByRole('main').getByRole('status').last();
const showAll = (page: Page) => page.getByRole('button', { name: 'Show all' });
const statuses = async (page: Page) =>
  (await cards(page).allInnerTexts()).map((text) => /Locked|Open|Beaten/.exec(text)?.[0]);
const beatenIn = async (page: Page) =>
  JSON.parse((await stored(page))[PROGRESS_KEY] ?? '{"beaten":[]}') as { beaten: string[] };
const key = `${CHALLENGE_KEY}c`;

/** Opens the rivals with this in storage, on a clock that only the test moves. */
async function openWith(page: Page, entries: Record<string, string>) {
  await store(page, mine);
  await put(page, entries);
  await openStill(page, RIVALS);
}
/** Everything that the page says, also to a screen reader or in its code. */
const everything = (page: Page) =>
  page.evaluate(() => `${document.title}\n${location.href}\n${document.documentElement.outerHTML}`);

test('the three rivals are there in order, with what each asks for and whether it’s open', async ({
  page,
}) => {
  await store(page, mine);
  const all = rivals.map(({ id }) => id);
  for (const [beaten, expected] of [
    [[], ['Open', 'Locked', 'Locked']],
    [['patrol'], ['Beaten', 'Open', 'Locked']],
    [
      ['patrol', 'collector'],
      ['Beaten', 'Beaten', 'Open'],
    ],
    [all, ['Beaten', 'Beaten', 'Beaten']],
  ] as const) {
    await put(page, { [PROGRESS_KEY]: progress(...beaten) });
    await open(page, RIVALS);
    await expect(cards(page)).toHaveCount(3);
    await expect.poll(() => statuses(page)).toEqual(expected);
    for (const [index, { name, description, hint, target }] of rivals.entries()) {
      const one = cards(page).nth(index);
      await expect(one.getByRole('heading')).toHaveText(`${index + 1}. ${name}`);
      for (const line of [description, `Hint: ${hint}`, `Win ${target} of 10 starts`]) {
        await expect(one).toContainText(line);
      }
      await expect(take(page, name)).toHaveCount(expected[index] === 'Locked' ? 0 : 1);
    }
    expect(await layoutProblems(page)).toEqual([]);
  }
});

test('beating a rival takes its target, turned over one at a time, and opens the next', async ({
  page,
}) => {
  await fixSeeds(page);
  await store(page, mine);
  await open(page, '/workshop?script=a');
  await panel(page).getByRole('button', { name: 'Rivals: Patrol is next' }).click();
  await expect(page).toHaveURL(RIVALS);
  await expect(heading(page)).toHaveText('Rivals');
  await page.evaluate(() => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    new MutationObserver(() => {
      const main = document.querySelector('main');
      const isOver = document.querySelectorAll('[aria-label*="not turned over"]').length === 0;
      if (main && !isOver) seen.push(`${document.title} ${main.innerHTML}`);
    }).observe(document, {
      ...{ subtree: true, childList: true, characterData: true, attributes: true },
    });
  });
  await take(page, 'Patrol').click();
  await expect(take(page, 'Patrol')).toBeFocused();
  await expect(squares(page)).toHaveCount(10);
  await expect(count(page)).toContainText('so far, 7 needed');
  await expect(count(page)).toContainText('You beat Patrol! Collector is the next rival.');
  await expect(turned(page)).toHaveCount(10);
  const said = await count(page).innerText();
  const won = (await turned(page).allInnerTexts()).filter((letter) => letter === 'W').length;
  expect(won).toBeGreaterThanOrEqual(7);
  expect(said).toContain(`${won} wins, `);
  await expect.poll(() => statuses(page)).toEqual(['Beaten', 'Open', 'Locked']);
  const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
  expect(seen.length).toBeGreaterThan(10);
  expect(seen.filter((text) => /You beat|Beaten|short of|Challenge Collector/.test(text))).toEqual(
    [],
  );

  // It's still so after a reload, and in the workshop.
  await page.reload();
  await expect.poll(() => statuses(page)).toEqual(['Beaten', 'Open', 'Locked']);
  await expect(turned(page)).toHaveCount(10);
  await page.getByRole('link', { name: 'Edit script' }).click();
  await expect(
    panel(page).getByRole('button', { name: 'Rivals: Collector is next' }),
  ).toBeVisible();
  // A match of the challenge wasn't one of the player's own.
  await page.goto('/replays');
  await expect(page.getByText('There are no practice matches to watch yet.')).toBeVisible();
});

test('missing the target unlocks nothing, and the player can try again from new starts', async ({
  page,
}) => {
  await fixSeeds(page);
  await store(page, { a: textScript('Mine', 'turn left') });
  await open(page, RIVALS);
  const seeds: string[] = [];
  for (let round = 0; round < 2; round += 1) {
    await take(page, 'Patrol').click();
    await expect(squares(page).getByRole('img', { name: 'not turned over yet' })).not.toHaveCount(
      0,
    );
    await showAll(page).click({ timeout: 20_000 });
    await expect(count(page)).toContainText('short of the 7 it takes to beat Patrol');
    await expect.poll(() => statuses(page)).toEqual(['Open', 'Locked', 'Locked']);
    expect((await beatenIn(page)).beaten).toEqual([]);
    seeds.push((await turned(page).first().getAttribute('aria-label')) ?? '');
  }
  expect(seeds[0]).not.toBe(seeds[1]);
});

/** Pairs that are the same up to a square, and differ from there on in what they lead to. */
const pairs = [
  { why: 'the last square decides', results: ['WWWWWWLLLW', 'WWWWWWLLLL'], from: 9 },
  { why: 'the target is reached early', results: ['WWWWWWWLLL', 'WWWWWWWWWW'], from: 7 },
  { why: 'it’s out of reach early', results: ['LLLLDDDDDD', 'LLLLWWWWWW'], from: 4 },
  { why: 'from the start', results: ['WWWWWWWWWW', 'LLLLLLLLLL'], from: 0 },
];
for (const { why, results, from } of pairs) {
  test(`nothing on the page tells what is under a square: ${why}`, async ({ page }) => {
    const pages: string[][] = [];
    for (const each of results) {
      await page.goto('/fonts/barlow-OFL.txt');
      await page.evaluate(() => {
        localStorage.clear();
      });
      await openWith(page, { [key]: challenge(each) });
      const steps: string[] = [];
      for (let shown = 0; shown <= from; shown += 1) {
        await expect(turned(page)).toHaveCount(shown);
        expect((await beatenIn(page)).beaten).toEqual([]);
        steps.push(await everything(page));
        await page.clock.runFor(500);
      }
      pages.push(steps);
      await expect(turned(page)).toHaveCount(from + 1);
    }
    expect(pages[0]).toHaveLength(from + 1);
    expect(pages[0]).toEqual(pages[1]);
  });
}

test('“Show all” shows everything at once, and keeps the keyboard’s place', async ({ page }) => {
  await openWith(page, { [key]: challenge('WWWWWWLLLW', 2) });
  await expect(turned(page)).toHaveCount(2);
  await expect(count(page)).toHaveText('Win. 2 wins so far, 7 needed. 8 starts left.');
  await showAll(page).click();
  await expect(turned(page)).toHaveCount(10);
  await expect(count(page)).toContainText('7 wins, 0 draws, 3 losses. You beat Patrol!');
  await expect(page.getByRole('heading', { name: 'Mine against Patrol' })).toBeFocused();
  await expect(page).toHaveURL(RIVALS);
  await expect(showAll(page)).toHaveCount(0);
  await expect.poll(() => statuses(page)).toEqual(['Beaten', 'Open', 'Locked']);
  // Nothing goes on afterwards.
  await page.clock.runFor(5000);
  await expect(turned(page)).toHaveCount(10);
});

test('only one challenge goes on at a time, also with another tab', async ({ page }) => {
  await openWith(page, { [PROGRESS_KEY]: progress('patrol'), [key]: challenge('LLLLLLLLLL', 3) });
  for (const name of ['Patrol', 'Collector']) {
    await expect(take(page, name)).toBeDisabled();
    await press(take(page, name));
  }
  await page.clock.runFor(100);
  expect(Object.keys(await stored(page)).filter((one) => one.startsWith(CHALLENGE_KEY))).toEqual([
    key,
  ]);
  await expect(turned(page)).toHaveCount(3);
  await showAll(page).click();
  // Another tab has started one since. This tab goes on with that.
  await page.evaluate(
    ([name, value]) => {
      localStorage.setItem(name, value);
    },
    [
      `${CHALLENGE_KEY}d`,
      challenge('WWWWWWWWWW', 1).replace('"playedAt":5', '"playedAt":9'),
    ] as const,
  );
  await take(page, 'Collector').click();
  await expect(turned(page)).toHaveCount(1);
  await expect(page.getByRole('heading', { name: 'Mine against Patrol' })).toBeVisible();
});

test('what another tab has shown already isn’t told here, and a hidden tab waits', async ({
  page,
}) => {
  await openWith(page, { [key]: challenge('WWWWWWWLLL', 2) });
  const before = await everything(page);
  await elsewhere(
    page,
    (name) => {
      localStorage.setItem(name, '{"format":1,"beaten":["patrol"]}');
    },
    PROGRESS_KEY,
  );
  expect(await everything(page)).toBe(before);
  const setHidden = (isHidden: boolean) =>
    page.evaluate(
      (state) => {
        Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
      },
      isHidden ? 'hidden' : 'visible',
    );
  await setHidden(true);
  await page.clock.runFor(5000);
  await expect(turned(page)).toHaveCount(2);
  await setHidden(false);
  await page.clock.runFor(500);
  await expect(turned(page)).toHaveCount(3);
  await showAll(page).click();
  await expect.poll(() => statuses(page)).toEqual(['Beaten', 'Open', 'Locked']);
});

test('leaving, a reload and Back go on from the square that was reached', async ({ page }) => {
  await openWith(page, { [key]: challenge('WLWLWLWLWL') });
  await page.clock.runFor(500);
  await page.clock.runFor(500);
  await expect(turned(page)).toHaveCount(2);
  await openStill(page, RIVALS);
  await expect(turned(page)).toHaveCount(2);
  await page.clock.runFor(500);
  await expect(turned(page)).toHaveCount(3);
  await page.getByRole('link', { name: 'Edit script' }).click();
  await arrive(page, 'Mine');
  // It waits while the player is away.
  await page.clock.runFor(10_000);
  await page.goBack();
  await arrive(page, 'Rivals');
  await expect(turned(page)).toHaveCount(3);
  await page.clock.runFor(500);
  await expect(turned(page)).toHaveCount(4);
});

test('leaving while the matches are still being played drops the challenge', async ({ page }) => {
  await store(page, mine);
  await openStill(page, RIVALS);
  await take(page, 'Patrol').click();
  await expect(count(page)).toHaveText('Playing 10 matches…');
  await expect(showAll(page)).toBeDisabled();
  await page.getByRole('link', { name: 'Edit script' }).click();
  await arrive(page, 'Mine');
  await page.clock.runFor(10_000);
  expect(Object.keys(await stored(page)).filter((one) => one.startsWith(CHALLENGE_KEY))).toEqual(
    [],
  );
});

test('with less motion, the results are there at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openWith(page, { [key]: challenge('WWWWWWLLLL') });
  await expect(turned(page)).toHaveCount(10);
  await expect(count(page)).toContainText('That’s 1 win short of the 7');
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  // The setting can change while they're being turned over.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await openWith(page, { [key]: challenge('WWWWWWLLLL') });
  await showAll(page).focus();
  await page.clock.runFor(500);
  await expect(turned(page)).toHaveCount(1);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(turned(page)).toHaveCount(10);
  await expect(page.getByRole('heading', { name: 'Mine against Patrol' })).toBeFocused();
});

test('a square leads to its match only once it’s turned over', async ({ page }) => {
  await openWith(page, { [key]: playedChallenge(4, 'patrol') });
  await expect(squares(page).nth(4).getByRole('img')).toHaveAccessibleName(
    'Start 5: not turned over yet',
  );
  await openStill(page, '/replays/practice/c-5');
  await expect(heading(page)).toHaveText('This square isn’t turned over yet');
  await page.getByRole('link', { name: 'Back to the rivals' }).click();
  await arrive(page, 'Rivals');
  await expect(turned(page)).toHaveCount(4);
  await turned(page).nth(1).click();
  await arrive(page, /Patrol/);
  const bar = page.getByRole('navigation', { name: 'Challenge against Patrol' });
  await expect(bar).toContainText('Start 2 of 10');
  await expect(bar).toContainText(/So far: \d wins?, \d draws?, \d loss/);
  await expect(bar.getByRole('list').getByRole('link')).toHaveCount(4);
  await page.goBack();
  await arrive(page, 'Rivals');
  await expect(turned(page).nth(1)).toBeFocused();
  await expect(turned(page)).toHaveCount(4);
});

test('a rival’s script is nowhere until it’s beaten', async ({ page }) => {
  const own = new Set(WAITING.split('\n').map((line) => line.trim()));
  await store(page, mine);
  for (const { id, name } of rivals) {
    const secret = linesOf(id).filter((line) => !own.has(line));
    expect(secret.length).toBeGreaterThan(0);
    const others = rivals.map((rival) => rival.id).filter((other) => other !== id);
    await put(page, { [key]: playedChallenge(10, id), [PROGRESS_KEY]: progress(...others) });
    await open(page, '/replays/practice/c-1');
    await page.getByRole('slider', { name: 'Turn' }).fill('5');
    await expect(page.getByRole('region', { name: 'Replay' })).toBeVisible();
    await expect(page.getByRole('button', { name: `Show ${name}’s` })).toHaveCount(0);
    // Progress that is damaged or cleared hides it too.
    for (const raw of ['{"format":1', progress()]) {
      await put(page, { [PROGRESS_KEY]: raw });
      await open(page, '/replays/practice/c-1');
      await expect(page.getByRole('button', { name: /^Show .*’s$/ })).toHaveCount(0);
    }
    await put(page, { [PROGRESS_KEY]: progress(id) });
    await open(page, '/replays/practice/c-1');
    await page.getByRole('button', { name: `Show ${name}’s` }).click();
    await expect(page.getByRole('region', { name: 'Replay' })).toContainText(secret[0] ?? '');
  }
  for (const { id } of rivals) {
    for (const path of [`/workshop?bot=${id}`, `/workshop?bot=${id}&editor=text`]) {
      await open(page, path);
      await expect(page.locator('.cm-content')).toHaveCount(0);
      await expect(page.getByText('This link asks for a bot that doesn’t exist.')).toBeVisible();
    }
  }
});

test('a rival that is open can be an opponent in practice, which doesn’t count', async ({
  page,
}) => {
  await fixSeeds(page);
  await store(page, mine);
  await open(page, '/workshop?script=a');
  await expect(opponent(page).getByRole('option')).toHaveText([
    ...['Charger', 'Sentry', 'Hunter', 'Patrol'],
  ]);
  await opponent(page).selectOption('Patrol');
  await startTest(page).click();
  await expect(panel(page).getByRole('status')).toContainText('against Patrol');
  expect((await beatenIn(page)).beaten).toEqual([]);
  await run(page).click();
  await view(page, 'Show result').click();
  await expect(page.getByRole('button', { name: 'Show Patrol’s' })).toHaveCount(0);
  expect((await beatenIn(page)).beaten).toEqual([]);
  // The opponent stays, unless it's locked by now.
  await put(page, {});
  await open(page, '/workshop?script=a');
  await expect(opponent(page)).toHaveValue('patrol');
});

test('a new player’s first match is against Charger, and the next rival is offered after it', async ({
  page,
}) => {
  await open(page, '/workshop?bot=hunter&editor=text');
  await expect(opponent(page)).toHaveValue('charger');
  await seed(page).fill('000001');
  await run(page).click();
  await expectReplay(page, '000001');
  const next = page.getByRole('link', { name: 'Next: challenge Patrol' });
  await view(page, 'Pause').click();
  await expect(next).toHaveCount(0);
  const arena = page.getByRole('img', { name: 'health' });
  const before = await boxOf(arena);
  await view(page, 'Show result').click();
  await expect(next).toBeVisible();
  // The arena stays as it is.
  expect(await boxOf(arena)).toEqual(before);
  expect(await layoutProblems(page)).toEqual([]);
  await next.click();
  await expect(heading(page)).toHaveText('Rivals');
  await expect(take(page, 'Patrol')).toBeEnabled();

  // A player who starts from Charger would only draw against it.
  await page.evaluate(() => {
    localStorage.clear();
  });
  await open(page, '/workshop?bot=charger&editor=text');
  await expect(opponent(page)).toHaveValue('sentry');
  // Whoever comes back keeps their opponent, also for another script.
  await opponent(page).selectOption('Hunter');
  await run(page).click();
  await expect(page.getByRole('region', { name: 'Replay' })).toBeVisible();
  await open(page, '/workshop?bot=sentry&editor=text');
  await expect(opponent(page)).toHaveValue('hunter');
});

test('progress that is damaged or can’t be stored doesn’t stop practice', async ({ page }) => {
  await store(page, mine);
  for (const raw of ['', 'null', '{"format":9}', '{"format":1,"beaten":7}']) {
    await put(page, { [PROGRESS_KEY]: raw });
    await open(page, RIVALS);
    await expect.poll(() => statuses(page)).toEqual(['Open', 'Locked', 'Locked']);
  }
  await put(page, { [key]: challenge('WWWWWWWWWW', 9) });
  await open(page, RIVALS);
  await expect(count(page)).toContainText('You beat Patrol!');
  expect((await beatenIn(page)).beaten).toEqual(['patrol']);
});

test('in a browser that stores nothing, a rival can be beaten until the reload', async ({
  page,
}) => {
  await fixSeeds(page);
  await store(page, mine);
  await fill(page);
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('Full', 'QuotaExceededError');
    };
  });
  await open(page, RIVALS);
  await take(page, 'Patrol').click();
  await expect(count(page)).toContainText('so far, 7 needed');
  await showAll(page).click();
  await expect(count(page)).toContainText('You beat Patrol!');
  await expect.poll(() => statuses(page)).toEqual(['Beaten', 'Open', 'Locked']);
  await expect(page.getByText('can’t store which rivals you’ve beaten')).toBeVisible();
  page.on('dialog', (dialog) => void dialog.accept());
  await page.reload();
  await expect.poll(() => statuses(page)).toEqual(['Open', 'Locked', 'Locked']);
});

test('a challenge works with only the keyboard, and is said as it goes', async ({ page }) => {
  await fixSeeds(page);
  await store(page, mine);
  await openStill(page, RIVALS);
  await page.getByRole('link', { name: 'Edit script' }).focus();
  await page.keyboard.press('Tab');
  await expect(take(page, 'Patrol')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(count(page)).toHaveText('Playing 10 matches…');
  await runUntil(page, async () => !(await count(page).innerText()).startsWith('Playing'));
  await expect(count(page)).toHaveText(/^0 wins so far, 7 needed\. 10 starts left\.$/);
  await expect(take(page, 'Patrol')).toBeFocused();
  await page.clock.runFor(500);
  await expect(count(page)).toHaveText(/^(Win|Draw|Loss)\. \d wins? so far, .* 9 starts left\.$/);
  await expect(turned(page).first()).toHaveAccessibleName(
    /^Start 1, seed [\da-f]{6}: (Win|Draw|Loss) /,
  );
  await page.keyboard.press('Tab');
  await expect(turned(page).first()).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(showAll(page)).toBeFocused();
  // It keeps the focus while the squares go on before it.
  await page.clock.runFor(500);
  await expect(turned(page)).toHaveCount(2);
  await expect(showAll(page)).toBeFocused();
  await page.keyboard.press('Space');
  await expect(page.getByRole('heading', { name: 'Mine against Patrol' })).toBeFocused();
  await expect(count(page)).toContainText('You beat Patrol!');
  await page.keyboard.press('Tab');
  await expect(turned(page).first()).toBeFocused();
  await expect(cards(page).nth(0)).toContainText('Beaten');
});

test('a script that can’t run is told why, and one that is gone too', async ({ page }) => {
  await store(page, { a: textScript('Mine', 'mvoe') });
  await open(page, RIVALS);
  await expect(take(page, 'Patrol')).toBeDisabled();
  await expect(take(page, 'Patrol')).toHaveAccessibleDescription('Fix the error to run this bot.');
  await press(take(page, 'Patrol'));
  await expect(squares(page)).toHaveCount(0);
  await open(page, '/workshop/rivals?script=nobody');
  await expect(heading(page)).toHaveText('Script not found');
  await open(page, '/workshop/rivals');
  await expect(page.getByRole('link', { name: 'See your scripts' })).toBeVisible();
  // The last change to the text goes along.
  await store(page, { a: textScript('Mine', 'move') });
  await open(page, '/workshop?script=a');
  await code(page).fill(builtInBots[1].text);
  await panel(page).getByRole('button', { name: 'Rivals: Patrol is next' }).click();
  await expect(take(page, 'Patrol')).toBeEnabled();
  expect(Object.values(await stored(page)).join()).toContain('turn right');
});

test('it fits at every width, before, during and after a challenge', async ({ page }) => {
  await store(page, { a: textScript('W'.repeat(40), WAITING) });
  for (const [state, shown] of [
    ['during', 4],
    ['after', 10],
  ] as const) {
    const long = challenge('WWWWWWWDLL', shown).replaceAll('"Mine"', `"${'W'.repeat(40)}"`);
    await put(page, { [key]: long });
    await openStill(page, RIVALS);
    for (const width of [1650, 1280, 1024, 935, 390]) {
      await page.setViewportSize({ width, height: 720 });
      await page.evaluate(() => {
        scrollTo(0, 0);
      });
      expect(await layoutProblems(page), `${state} at ${width}`).toEqual([]);
    }
    expect(await textSmallerThan(page, 15)).toEqual([]);
    for (const square of await turned(page).all()) {
      const { width, height } = await boxOf(square);
      expect(Math.min(width, height)).toBeGreaterThanOrEqual(44);
    }
  }
});

test('all of a challenge is in a window of 1280 by 720', async ({ page }) => {
  await openWith(page, { [key]: challenge('WWWWWWLLLL', 6) });
  for (const one of [take(page, 'Patrol'), showAll(page), count(page), squares(page).last()]) {
    await expect(one).toBeInViewport({ ratio: 1 });
  }
  const before = await boxOf(squares(page).first());
  await showAll(page).click();
  expect((await boxOf(squares(page).first())).y).toBe(before.y);
  await expect(count(page)).toBeInViewport({ ratio: 1 });
});
