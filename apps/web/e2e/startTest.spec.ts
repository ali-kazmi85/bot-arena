// Testing a script from ten starts, watching the matches, and going on to change the script.
import { expect, type Page } from '@playwright/test';
import { builtInBots, builtInPrograms } from '../../../packages/script/src/index.ts';
import { KEY, layoutProblems, open, store, stored, textSmallerThan } from './page.ts';
import {
  blockScript,
  code,
  edit,
  expectReplay,
  fill,
  fresh,
  heading,
  matchesIn,
  opponent,
  panel,
  press,
  run,
  same,
  seed,
  startTest,
  test,
  textScript,
  timeline,
  workspace,
  openAgainst,
  enterScript,
} from './practicePage.ts';

test.use({ viewport: { width: 1280, height: 720 } });

const TEST_KEY = 'bot-arena:starts:';
const newStarts = (page: Page) => panel(page).getByRole('button', { name: '10 new starts' });
const status = (page: Page) => panel(page).getByRole('status');
const marks = (page: Page) =>
  page.getByRole('list', { name: 'Matches of the test' }).getByRole('link');
const bar = (page: Page) => page.getByRole('navigation', { name: 'Test of 10 starts' });
const testsIn = async (page: Page) =>
  Object.keys(await stored(page)).filter((key) => key.startsWith(TEST_KEY));
/** What each mark says, as in “Start 1, seed 0000aa: Win on turn 12”. */
const names = (page: Page) =>
  marks(page).evaluateAll((links) => links.map((link) => link.getAttribute('aria-label') ?? ''));
const seedOf = (name: string) => /seed ([\da-f]{6})/.exec(name)?.[1] ?? '';
const count = (list: string[], word: string) => list.filter((name) => name.includes(word)).length;
const done = async (page: Page) => {
  await expect(status(page)).toHaveText(/^\d+ wins?, \d+ draws?, \d+ loss(es)? against /);
};

/** Makes the starts the same in every run of a test. Hunter wins, draws and loses some of them. */
const fixSeeds = (page: Page) =>
  page.addInitScript(() => {
    let state = 105;
    crypto.getRandomValues = <T extends ArrayBufferView | null>(array: T): T => {
      if (array instanceof Uint8Array) {
        for (const index of array.keys()) {
          state = (state * 48_271) % 2_147_483_647;
          array[index] = state >> 8;
        }
      }
      return array;
    };
  });

/** Holds the matches back until `playOne`. They are the only timers without a delay. */
async function holdMatches(page: Page) {
  await page.evaluate(() => {
    const waiting = new Map<number, () => void>();
    const set = window.setTimeout.bind(window);
    const clear = window.clearTimeout.bind(window);
    let id = 0;
    Object.assign(window, {
      waiting,
      setTimeout: (action: () => void, delay?: number, ...rest: unknown[]) => {
        if (delay !== undefined) return set(action, delay, ...rest);
        id -= 1;
        waiting.set(id, action);
        return id;
      },
      clearTimeout: (timer: number) => {
        if (!waiting.delete(timer)) clear(timer);
      },
    });
  });
  type Held = Window & { waiting: Map<number, () => void> };
  const waiting = () => page.evaluate(() => (window as unknown as Held).waiting.size);
  const playOne = () =>
    page.evaluate(() => {
      const held = (window as unknown as Held).waiting;
      const [first] = held;
      if (!first) throw new Error('No match is waiting.');
      held.delete(first[0]);
      first[1]();
    });
  return { waiting, playOne };
}

test('ten starts are played, counted and watched, and lead back to the results', async ({
  page,
}) => {
  test.slow();
  await fixSeeds(page);
  await store(page, { a: textScript('Mine', builtInBots[2].text) });
  await openAgainst(page, 'Sentry');
  await startTest(page).click();
  await done(page);
  const results = await names(page);
  expect(new Set(results.map(seedOf)).size).toBe(10);
  const wins = count(results, ': Win');
  const draws = count(results, ': Draw');
  const losses = count(results, ': Loss');
  expect(wins + draws + losses).toBe(10);
  expect(Math.min(wins, draws, losses)).toBeGreaterThan(0);
  await expect(status(page)).toContainText(
    `${wins} win${wins === 1 ? '' : 's'}, ${draws} draw${draws === 1 ? '' : 's'}, ${losses} loss${losses === 1 ? '' : 'es'}`,
  );
  await expect(marks(page).last()).toBeInViewport();
  const editor = page.url();

  // Each replay says the same as its mark.
  const seen = { Win: 0, Draw: 0, Loss: 0 };
  for (const [index, name] of results.entries()) {
    await marks(page).nth(index).click();
    await expect(page.getByText(`Practice match, seed ${seedOf(name)}`)).toBeVisible();
    await expect(bar(page)).toContainText(`Start ${index + 1} of 10`);
    const said = await heading(page).innerText();
    const outcome = said.startsWith('You beat')
      ? 'Win'
      : said.startsWith('You lost')
        ? 'Loss'
        : 'Draw';
    expect(name).toContain(`: ${outcome}`);
    // The heading has the turn, also where the mark says that it was the last one.
    const how = name.split(outcome)[1]?.replace('at the turn limit', 'on turn 200') ?? '';
    if (outcome === 'Draw') expect(how).not.toContain('energy');
    else expect(said.endsWith(how), `${said}: ${name}`).toBe(true);
    seen[outcome] += 1;
    await page.goBack();
    await expect(page).toHaveURL(editor);
    await expect(marks(page).nth(index)).toBeFocused();
    await expect(marks(page).nth(index)).toBeInViewport();
  }
  expect(seen).toEqual({ Win: wins, Draw: draws, Loss: losses });
  // They haven't pushed out the matches that the player ran, or joined them.
  expect(await matchesIn(page)).toEqual([]);
  expect(await testsIn(page)).toHaveLength(1);

  // The results are over each replay too, also after a reload.
  await marks(page).nth(2).click();
  await page.reload();
  await expect(marks(page).nth(2)).toHaveAttribute('aria-current', 'page');
  expect(await names(page)).toEqual(results);
  await marks(page).nth(9).click();
  await expect(page.getByText(`seed ${seedOf(results[9] ?? '')}`)).toBeVisible();
  await expect(page.getByRole('main')).toBeFocused();
  // “Edit line” leads to the script, where the ten results are, and “Run match” has that start.
  await timeline(page).fill('3');
  await edit(page).click();
  await expect(seed(page)).toHaveValue(seedOf(results[9] ?? ''));
  expect(await names(page)).toEqual(results);
  await expect(same(page)).toHaveCount(0);
  await run(page).click();
  await expect(page.getByText(`seed ${seedOf(results[9] ?? '')}`)).toBeVisible();
  await expect(bar(page)).toHaveCount(0);
});

test('a change is compared on the same ten starts, until the player wants new ones', async ({
  page,
}) => {
  await fixSeeds(page);
  await store(page, { a: textScript('Mine', 'turn left') });
  await openAgainst(page, 'Sentry');
  await expect(newStarts(page)).toHaveCount(0);
  await startTest(page).click();
  await done(page);
  const before = await names(page);
  const [counted = ''] = (await status(page).innerText()).split(' against');

  await enterScript(page, builtInBots[2].text);
  await expect(panel(page).getByText('You have changed the script since this test.')).toBeVisible();
  await startTest(page).click();
  await expect(status(page)).toContainText(`Before your changes, from the same starts: ${counted}`);
  await expect(panel(page).getByText('You have changed the script')).toHaveCount(0);
  const after = await names(page);
  expect(after.map(seedOf)).toEqual(before.map(seedOf));
  expect(after).not.toEqual(before);

  // The same once more is the same test.
  expect(await testsIn(page)).toHaveLength(2);
  await startTest(page).click();
  await expect(startTest(page)).toHaveAttribute('aria-disabled', 'false');
  expect(await testsIn(page)).toHaveLength(2);

  await newStarts(page).click();
  await expect(status(page)).not.toContainText('Before your changes');
  await done(page);
  const others = (await names(page)).map(seedOf);
  expect(others.filter((one) => before.map(seedOf).includes(one))).toEqual([]);

  // All of it is there after a reload, and so is the opponent.
  await opponent(page).selectOption('Charger');
  await startTest(page).click();
  await expect(status(page)).toContainText('against Charger');
  await page.reload();
  await expect(status(page)).toContainText('against Charger');
  await expect(opponent(page)).toHaveValue('charger');
  expect((await names(page)).map(seedOf)).toEqual(others);
});

test('counts from before a release that changed the opponent aren’t compared with', async ({
  page,
}) => {
  await store(page, { a: textScript('Mine', 'turn left') });
  await openAgainst(page, 'Sentry');
  await run(page).click();
  await expect(timeline(page)).toBeVisible();
  await page.goBack();
  await startTest(page).click();
  await done(page);
  const [old = ''] = await testsIn(page);
  await enterScript(page, builtInBots[2].text);
  await startTest(page).click();
  await expect(status(page)).toContainText('Before your changes, from the same starts:');
  const counted = await status(page).getByRole('paragraph').first().innerText();

  // What an older release would have stored: its matches went another way than they go now.
  await page.evaluate((key) => {
    const record = localStorage.getItem(key) ?? '';
    localStorage.setItem(key, record.replace(/"checksum":"\w+"/g, '"checksum":"00000000"'));
  }, old);
  const before = await stored(page);
  await page.reload();
  await done(page);
  await expect(status(page)).toContainText(counted);
  await expect(status(page)).not.toContainText('Before your changes');
  await expect(marks(page)).toHaveCount(10);
  // Nothing else has changed, and the next change is compared again.
  expect(await stored(page)).toEqual(before);
  await expect(code(page)).toContainText('scan is enemy');
  await enterScript(page, 'move');
  await startTest(page).click();
  await expect(status(page)).toContainText(
    `Before your changes, from the same starts: ${counted.split(' against')[0]}`,
  );
});

test('the version before is looked for in between, and nothing moves when it comes', async ({
  page,
}) => {
  await store(page, { a: textScript('Mine', 'turn left'), b: textScript('Other', 'move') });
  await openAgainst(page, 'Sentry');
  await startTest(page).click();
  await done(page);
  await enterScript(page, builtInBots[2].text);
  const line = panel(page).getByText('Before your changes, from the same starts:');
  const { waiting, playOne } = await holdMatches(page);

  // A new test is shown all at once, so that it's also read out once.
  await startTest(page).click();
  for (let match = 1; match <= 30; match += 1) {
    await expect(status(page)).toHaveText('Playing 10 matches…');
    await expect(startTest(page)).toHaveAttribute('aria-disabled', 'true');
    // More presses start nothing, also while the matches before are played again.
    if (match === 15) await press(startTest(page));
    expect(await waiting()).toBe(1);
    await playOne();
  }
  await expect(line).toBeVisible();
  expect(await waiting()).toBe(0);
  const results = await names(page);
  const finish = async () => {
    while ((await waiting()) > 0) await playOne();
  };

  // Back from a match, the results are there at once, and the line comes later.
  const comeBack = async () => {
    await marks(page).first().click();
    await expect(bar(page)).toBeVisible();
    await page.goBack();
    await done(page);
    await expect.poll(waiting).toBe(1);
    await expect(line).toHaveCount(0);
  };
  await comeBack();
  expect(await names(page)).toEqual(results);
  await seed(page).fill('0000aa');
  await page.evaluate(() => {
    const region = document.querySelector('form [role=status]');
    const said: string[] = [];
    Object.assign(window, { said });
    if (region)
      new MutationObserver(() => said.push(region.textContent)).observe(region, {
        ...{ childList: true, subtree: true, characterData: true },
      });
  });
  const places = () =>
    panel(page).evaluate((form) =>
      [...form.querySelectorAll('a, button, input')].map((each) => {
        const { x, y, width, height } = each.getBoundingClientRect();
        return [x, y, width, height].join();
      }),
    );
  const before = await places();
  await finish();
  await expect(line).toBeVisible();
  expect(await places()).toEqual(before);
  await expect(seed(page)).toBeFocused();
  const said = await page.evaluate(() => (window as unknown as { said: string[] }).said);
  expect(said).toEqual([await status(page).evaluate((region) => region.textContent)]);

  // An edit in the meantime changes nothing about the two tests.
  await comeBack();
  await playOne();
  await enterScript(page, 'shoot');
  await expect(panel(page).getByText('You have changed the script since this test.')).toBeVisible();
  await finish();
  await expect(line).toBeVisible();

  // Another script, or another page, ends it.
  await comeBack();
  await playOne();
  await page.getByRole('link', { name: /^Other/ }).click();
  await expect(page).toHaveURL('/workshop?script=b');
  await expect.poll(waiting).toBe(0);
  await expect(status(page)).toHaveText('');
  await page.goBack();
  await done(page);
  await expect.poll(waiting).toBe(1);

  // So does a new test, whose results never get the line of the last ones.
  await playOne();
  await newStarts(page).click();
  for (let match = 1; match <= 10; match += 1) {
    expect(await waiting()).toBe(1);
    await playOne();
  }
  await done(page);
  expect(await waiting()).toBe(0);
  expect(await names(page)).not.toEqual(results);
  await expect(line).toHaveCount(0);

  // A test that was played is kept, even if the player leaves before it's compared.
  await enterScript(page, 'move');
  await startTest(page).click();
  for (let match = 1; match <= 12; match += 1) await playOne();
  await expect(status(page)).toHaveText('Playing 10 matches…');
  await page.getByRole('navigation').getByRole('link', { name: 'Replays' }).click();
  await expect(heading(page)).toHaveText('Replays');
  await expect.poll(waiting).toBe(0);
  await page.goBack();
  await done(page);
  await expect(panel(page).getByText('You have changed the script')).toHaveCount(0);
  await finish();
  await expect(line).toBeVisible();
});

test('a browser that refuses to note the setup still tests and runs the script', async ({
  page,
}) => {
  await store(page, { a: textScript('Mine', 'loop { move }') });
  await openAgainst(page, 'Sentry');
  await page.evaluate(() => {
    // As browsers do after too many changes in a short time.
    history.replaceState = () => {
      throw new DOMException('Too many calls', 'SecurityError');
    };
  });
  await seed(page).fill('0000aa');
  await startTest(page).click();
  await done(page);
  await run(page).click();
  await expectReplay(page, '0000aa');
  expect(await matchesIn(page)).toHaveLength(1);
});

test('the seed field keeps what was typed, and “Same start” the last match’s start', async ({
  page,
}) => {
  const watchAndReturn = async (index: number) => {
    await marks(page).nth(index).click();
    await expect(bar(page)).toContainText(`Start ${index + 1} of 10`);
    await page.goBack();
    await expect(marks(page).nth(index)).toBeFocused();
  };
  await store(page, { a: textScript('Mine', 'loop { move }'), b: textScript('Other', 'move') });
  await openAgainst(page, 'Sentry');

  // Before any match there is no start to play again, whatever is in the field.
  await seed(page).fill('0000cc');
  await startTest(page).click();
  await done(page);
  await watchAndReturn(0);
  await expect(seed(page)).toHaveValue('0000cc');
  await expect(same(page)).toHaveCount(0);

  await seed(page).fill('0000aa');
  await run(page).click();
  await expectReplay(page, '0000aa');
  await page.goBack();
  await expect(seed(page)).toHaveValue('0000aa');

  // Typed before the test, also if it's no seed, and after it.
  for (const [index, typed] of ['0000bb', '', ' 0000B', 'é🤖'].entries()) {
    await seed(page).fill(typed);
    await startTest(page).click();
    await done(page);
    await watchAndReturn(index);
    await expect(seed(page)).toHaveValue(typed);
    await expect(seed(page)).toHaveAttribute('aria-invalid', 'false');
    await expect(same(page)).toBeVisible();
  }
  // Far more than a seed has isn't all remembered.
  await seed(page).fill('x'.repeat(200_000));
  await watchAndReturn(4);
  await expect(seed(page)).toHaveValue('x'.repeat(1000));
  await seed(page).fill('0000dd');
  await opponent(page).selectOption('Charger');
  await watchAndReturn(4);
  await expect(seed(page)).toHaveValue('0000dd');
  await expect(opponent(page)).toHaveValue('charger');

  // A reload of the match, or of the script, forgets nothing.
  await marks(page).nth(5).click();
  await page.reload();
  await expect(bar(page)).toContainText('Start 6 of 10');
  await page.goBack();
  await expect(seed(page)).toHaveValue('0000dd');
  await page.reload();
  await expect(seed(page)).toHaveValue('0000dd');

  // Another script has a field of its own.
  await page.getByRole('link', { name: /^Other/ }).click();
  await expect(seed(page)).not.toHaveValue('0000dd');
  await page.goBack();
  await expect(seed(page)).toHaveValue('0000dd');

  await same(page).click();
  await expectReplay(page, '0000aa');
  await page.goBack();
  await expect(seed(page)).toHaveValue('0000aa');
});

test('a match in between is the one that “Same start” plays after going back twice', async ({
  page,
}) => {
  await store(page, { a: textScript('Mine', 'loop { move }') });
  await openAgainst(page, 'Sentry');
  await seed(page).fill('0000aa');
  await run(page).click();
  await expectReplay(page, '0000aa');
  await open(page, '/workshop?script=a');
  await seed(page).fill('0000bb');
  await startTest(page).click();
  await done(page);
  await marks(page).first().click();
  await expect(bar(page)).toBeVisible();
  // To the script again, with the start of that match, and on with another.
  await edit(page).click();
  await seed(page).fill('0000cc');
  await run(page).click();
  await expectReplay(page, '0000cc');
  await page.goBack();
  await expect(seed(page)).toHaveValue('0000cc');
  await page.goBack();
  await expect(bar(page)).toBeVisible();
  await page.goBack();
  await expect(seed(page)).toHaveValue('0000bb');
  await same(page).click();
  await expectReplay(page, '0000cc');

  // Another tab has a field of its own, but the matches are those of the browser.
  await open(page, '/workshop?script=a');
  await seed(page).fill('0000ee');
  await startTest(page).click();
  await done(page);
  const other = await page.context().newPage();
  await open(other, '/workshop?script=a');
  await expect(seed(other)).toHaveValue('0000cc');
  await seed(other).fill('0000dd');
  await run(other).click();
  await expectReplay(other, '0000dd');
  await other.close();
  await marks(page).first().click();
  await expect(bar(page)).toBeVisible();
  await page.goBack();
  await expect(seed(page)).toHaveValue('0000ee');
  await same(page).click();
  await expectReplay(page, '0000dd');
});

test('a script that can’t run says the same to a test as to a match', async ({ page }) => {
  const missing = { type: 'if', branches: [{ condition: null, body: [] }], else: null };
  const draft = { version: 1, pieces: [{ x: 36, y: 28, body: [missing] }] };
  await store(page, {
    a: textScript('Mine', 'mvoe\nshot'),
    b: textScript('Mine', ''),
    c: blockScript('Mine', { program: builtInPrograms.hunter, draft }),
  });
  for (const [id, reason] of [
    ['a', 'Fix the 2 errors to run this bot.'],
    ['b', 'Type at least one command to run this bot.'],
    ['c', 'Fix the problem with the blocks to run this bot.'],
  ] as const) {
    await open(page, `/workshop?script=${id}`);
    await expect(panel(page).getByText(reason)).toHaveCount(1);
    for (const button of [run(page), startTest(page), fresh(page)]) {
      await expect(button).toHaveAccessibleDescription(reason);
      await expect(button).toHaveAttribute('aria-disabled', 'true');
      await press(button);
    }
    await expect(page).toHaveURL(`/workshop?script=${id}`);
    await expect(status(page)).toHaveText('');
    expect(await testsIn(page)).toEqual([]);
  }
  await open(page, '/workshop?script=a');
  await enterScript(page, 'move');
  await startTest(page).click();
  await done(page);
  // The results stay when the script breaks after a test.
  await enterScript(page, 'mvoe');
  for (const button of [startTest(page), newStarts(page)]) {
    await expect(button).toHaveAccessibleDescription('Fix the error to run this bot.');
    await press(button);
  }
  await expect(marks(page)).toHaveCount(10);
  expect(await testsIn(page)).toHaveLength(1);
});

test('the page responds while the ten are played, and more presses don’t start more', async ({
  page,
}) => {
  await store(page, { a: textScript('Mine', 'loop { move }') });
  await openAgainst(page, 'Sentry');
  const { waiting, playOne } = await holdMatches(page);
  await startTest(page).click();
  await expect(status(page)).toHaveText('Playing 10 matches…');
  await expect(startTest(page)).toHaveAttribute('aria-disabled', 'true');
  await expect(startTest(page)).toBeFocused();
  await press(startTest(page));
  await startTest(page).press('Enter');
  expect(await waiting()).toBe(1);
  // One at a time, and the page does as it's told in between. The test keeps what it began with.
  for (let match = 1; match <= 10; match += 1) {
    if (match === 4) await enterScript(page, 'turn left');
    if (match === 5) await opponent(page).selectOption('Charger');
    await playOne();
    expect(await waiting()).toBe(match < 10 ? 1 : 0);
  }
  await expect(status(page)).toContainText('against Sentry');
  await expect(panel(page).getByText('You have changed the script since this test.')).toBeVisible();
  const [key = ''] = await testsIn(page);
  expect(await testsIn(page)).toHaveLength(1);
  expect((await stored(page))[key]).toContain('loop { move }');
  await expect(startTest(page)).toHaveAttribute('aria-disabled', 'false');

  // Leaving stops it.
  await startTest(page).click();
  expect(await waiting()).toBe(1);
  await page.getByRole('navigation').getByRole('link', { name: 'Replays' }).click();
  await expect(heading(page)).toHaveText('Replays');
  expect(await waiting()).toBe(0);
  expect(await testsIn(page)).toHaveLength(1);
  await page.goBack();
  await expect(marks(page)).toHaveCount(10);
});

test('two quick clicks start one test', async ({ page }) => {
  await store(page, { a: textScript('Mine', 'loop { move }') });
  await openAgainst(page, 'Sentry');
  await startTest(page).dblclick();
  await done(page);
  await fresh(page).dblclick();
  await expect(timeline(page)).toBeVisible();
  expect(await matchesIn(page)).toHaveLength(1);
  expect(await testsIn(page)).toHaveLength(1);
});

test('a test that can’t be stored is still shown, and scripts get its room first', async ({
  page,
}) => {
  await store(page, { a: textScript('Mine', 'loop { move }') });
  await open(page, '/workshop?script=a');
  await run(page).click();
  await expect(timeline(page)).toBeVisible();
  await edit(page).click();
  await startTest(page).click();
  await done(page);
  await fill(page);
  await enterScript(page, `${'# a longer script\n'.repeat(5)}move`);
  await expect.poll(() => testsIn(page)).toEqual([]);
  expect(await matchesIn(page)).toHaveLength(1);

  await fill(page);
  await startTest(page).click();
  await expect(panel(page).getByText('This browser can’t store the test')).toBeVisible();
  // It didn't take the match's room.
  expect(await matchesIn(page)).toHaveLength(1);
  await marks(page).nth(3).click();
  await expect(bar(page)).toContainText('Start 4 of 10');
  await expect(page.getByRole('alert')).toContainText('isn’t saved');
  await page.reload();
  await expect(heading(page)).toHaveText('Replay not found');
  await expect(page.getByRole('main')).toContainText('keeps the last 10 tests');
});

test('a test that is gone, damaged or newer says so, and so does an odd address', async ({
  page,
}) => {
  await store(page, { a: textScript('Mine', 'loop { move }') });
  await openAgainst(page, 'Sentry');
  await startTest(page).click();
  await done(page);
  const [key = ''] = await testsIn(page);
  const good = (await stored(page))[key] ?? '';
  const address = `/replays/practice/${key.slice(TEST_KEY.length)}`;
  for (const [value, title] of [
    [good.replace(/"seed":"\w+"/, '"seed":"nope"'), 'This replay can’t be shown'],
    [good.replace('"format":1', '"format":2'), 'This replay can’t be shown'],
    [good.replace('"opponent":"sentry"', '"opponent":"retired"'), 'This replay can’t be shown'],
    [good, /^You |draw/i],
  ] as const) {
    await page.evaluate(
      ([name, data]) => {
        localStorage.setItem(name, data);
      },
      [key, value] as const,
    );
    await page.goto(`${address}-1`);
    await expect(heading(page)).toHaveText(title);
    await open(page, '/workshop?script=a');
    await expect(startTest(page)).toBeVisible();
  }
  for (const odd of ['-0', '-11', '-', '-1-1', '', '-01']) {
    await page.goto(address + odd);
    await expect(heading(page), odd).toHaveText('Replay not found');
  }
});

test('deleting a script says that its tests keep a copy', async ({ page }) => {
  await store(page, { a: textScript('Mine', 'move') });
  await open(page, '/workshop?script=a');
  await startTest(page).click();
  await done(page);
  await open(page, '/workshop');
  await page.getByRole('button', { name: 'Delete Mine' }).click();
  await expect(page.getByRole('dialog').getByText('keep a copy in this browser')).toBeVisible();
});

test('ten starts work by keyboard, with blocks', async ({ page }) => {
  await open(page, '/workshop?bot=hunter&editor=blocks');
  await startTest(page).focus();
  await page.keyboard.press('Enter');
  await done(page);
  await page.keyboard.press('Tab');
  await expect(newStarts(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(marks(page).first()).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(bar(page)).toContainText('Start 1 of 10');
});

for (const [width, height] of [
  [1280, 720],
  [820, 1000],
  [390, 844],
  [320, 640],
] as const) {
  test(`the results fit at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await store(page, { a: textScript('W'.repeat(40), 'turn left') });
    await open(page, '/workshop?script=a');
    // The site's header isn't made for the narrowest phones yet.
    const hideHeader = async () => {
      if (width < 500) await page.addStyleTag({ content: 'header { display: none !important }' });
    };
    await hideHeader();
    await startTest(page).click();
    await done(page);
    await enterScript(page, builtInBots[2].text);
    await startTest(page).click();
    await expect(status(page)).toContainText('Before your changes');
    await enterScript(page, 'move');
    await expect(panel(page).getByText('You have changed the script')).toBeVisible();
    // On a wide screen, the panel scrolls on its own.
    await panel(page).evaluate((form) => {
      form.closest('aside')?.scrollTo(0, 0);
      scrollTo(0, 0);
    });
    expect(await layoutProblems(page)).toEqual([]);
    expect(await textSmallerThan(page, 15)).toEqual([]);
    for (const mark of await marks(page).all()) {
      const box = await mark.boundingBox();
      expect(box?.height).toBeGreaterThanOrEqual(44);
      expect(box?.width).toBeGreaterThanOrEqual(44);
    }
    await marks(page).first().click();
    // At the start no sensor has returned anything, which goes over the end of a long line.
    await timeline(page).fill('0');
    await page.evaluate(() => {
      scrollTo(0, 0);
    });
    expect(await layoutProblems(page)).toEqual([]);
  });
}

test.describe('after a match, the changes from before it can be undone', () => {
  const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true });

  test('in a text script, and each script has its own', async ({ page }) => {
    await store(page, { a: textScript('Mine', 'move'), b: textScript('Other', 'shoot') });
    await open(page, '/workshop?script=a');
    await code(page).press('ControlOrMeta+End');
    await page.keyboard.type('\nshoot');
    await expect(code(page)).toContainText('shoot');
    await run(page).click();
    await expect(timeline(page)).toBeVisible();
    await edit(page).click();
    await expect(code(page)).toContainText('shoot');

    await page.getByRole('link', { name: /^Other/ }).click();
    await expect(code(page)).toHaveText('shoot');
    await code(page).press('ControlOrMeta+z');
    await expect(code(page)).toHaveText('shoot');
    await page.getByRole('link', { name: /^Mine/ }).click();
    await expect(code(page)).toContainText('move');
    await code(page).press('ControlOrMeta+z');
    await expect(code(page)).toHaveText('move');
    await code(page).press('ControlOrMeta+Shift+z');
    await expect(code(page)).toContainText('shoot');
  });

  test('in a block script, also after a second match', async ({ page }) => {
    await open(page, '/workshop?bot=hunter&editor=blocks');
    const text = page.locator('pre');
    const start = await text.innerText();
    const pick = async (index: number, name: string) => {
      await workspace(page).locator('.scan .blocklyEditableField').nth(index).click();
      await page.getByRole('option', { name }).click();
    };
    await pick(1, 'energy');
    await expect(text).toContainText('else if scan is energy');
    for (let match = 0; match < 2; match += 1) {
      await run(page).click();
      // From the start, since “Edit line N” would scroll the blocks to that line.
      await timeline(page).fill('0');
      await edit(page).click();
      await expect(text).toContainText('else if scan is energy');
    }
    await pick(0, 'wall');
    await expect(text).toContainText('if scan is wall');
    const both = await text.innerText();
    await undo(page).click();
    await expect(text).toContainText('if scan is enemy');
    await undo(page).click();
    await expect(text).toHaveText(start, { useInnerText: true });
    // Blockly takes keys once the click is over, and those of Windows, which the test’s browser says it’s on.
    await workspace(page).locator('.shoot.blocklyDraggable').click();
    await expect(page.locator('.blocklyDraggable.blocklySelected')).toHaveCount(1);
    await expect(async () => {
      await page.keyboard.press('Control+Shift+z');
      await expect(text).toHaveText(both, { useInnerText: true, timeout: 200 });
    }).toPass();
  });

  test('but not over a version from elsewhere', async ({ page }) => {
    await store(page, { a: textScript('Mine', 'move') });
    await open(page, '/workshop?script=a');
    await enterScript(page, 'shoot');
    await expect(page.getByText('Text script, saved in this browser')).toBeVisible();
    await run(page).click();
    await expect(timeline(page)).toBeVisible();
    const other = await page.context().newPage();
    await other.goto('/fonts/barlow-OFL.txt');
    await other.evaluate(
      ([key, data]) => {
        localStorage.setItem(key, data);
      },
      [`${KEY}a`, textScript('Mine', 'turn left')] as const,
    );
    await other.close();
    await edit(page).click();
    await expect(code(page)).toHaveText('turn left');
    await code(page).press('ControlOrMeta+z');
    await expect(code(page)).toHaveText('turn left');
  });
});
