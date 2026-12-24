// Practice matches in the real game: the panel beside both editors, the replay, and the way back.
import { expect, test as base, type Locator, type Page } from '@playwright/test';
import { builtInPrograms } from '../../../packages/script/src/index.ts';
import { fullText } from '../../../packages/match-cli/src/full-script.ts';
import { boxOf, KEY, layoutProblems, open, store, stored, textSmallerThan } from './page.ts';

const MATCH_KEY = 'bot-arena:practice:';

/** Fails a test if the page asks the API for anything, logs anything or has an error. */
const test = base.extend<{ quiet: undefined }>({
  quiet: [
    async ({ context }, use) => {
      const heard: string[] = [];
      context.on('request', (request) => {
        const { pathname, origin } = new URL(request.url());
        if (/^\/api(\/|$)/i.test(pathname) || origin !== base.info().project.use.baseURL) {
          if (!request.url().startsWith('data:')) heard.push(request.url());
        }
      });
      context.on('console', (message) => {
        // About a file that the browser couldn't get, which some tests cause, or about its own work
        // to show 3D graphics without a graphics card.
        const isExpected = /^(TypeError: )?Failed to (load|fetch)|GPU stall due to ReadPixels/;
        if (!isExpected.test(message.text())) heard.push(message.text());
      });
      context.on('weberror', (error) => heard.push(error.error().message));
      await use(undefined);
      expect(heard).toEqual([]);
    },
    { auto: true },
  ],
});
test.use({ viewport: { width: 1440, height: 1000 } });

const textScript = (name: string, text: string) =>
  JSON.stringify({ format: 1, name, content: { type: 'text', text } });
const blockScript = (name: string, content: object = { program: builtInPrograms.hunter }) => {
  const format = 'draft' in content ? 2 : 1;
  return JSON.stringify({ format, name, content: { type: 'blocks', ...content } });
};

const panel = (page: Page) => page.getByRole('form', { name: 'Practice match' });
const run = (page: Page) => panel(page).getByRole('button', { name: 'Run match' });
const seed = (page: Page) => panel(page).getByRole('textbox', { name: 'Seed' });
const random = (page: Page) => panel(page).getByRole('button', { name: 'Random seed' });
const last = (page: Page) => panel(page).getByRole('button', { name: 'Last seed' });
const opponent = (page: Page) => panel(page).getByRole('combobox', { name: 'Opponent' });
/** Its label says that it's disabled, so Playwright would wait. A player can press it all the same. */
const press = (button: Locator) => button.click({ force: true });
const workspace = (page: Page) => page.getByRole('region', { name: 'Blocks workspace' });
const heading = (page: Page) => page.getByRole('heading', { level: 1 });
const code = (page: Page) => page.getByRole('textbox', { name: 'Script' });
const timeline = (page: Page) => page.getByRole('slider', { name: 'Turn' });
const canvas = (page: Page) => page.getByRole('img', { name: 'health' }).locator('canvas');
const view = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const edit = (page: Page) => page.getByRole('link', { name: /^Edit (line|script)/ });
const expectReplay = async (page: Page, of: string) => {
  await expect(page.getByText(`Practice match, seed ${of}`)).toBeVisible();
  await expect(page).toHaveURL(/\/replays\/practice\/[\da-f]{16}$/);
};
const matchesIn = async (page: Page) =>
  Object.keys(await stored(page)).filter((key) => key.startsWith(MATCH_KEY));

/** Changes storage as another tab does. */
async function elsewhere(page: Page, change: (key: string) => void, key: string) {
  const other = await page.context().newPage();
  await other.goto('/fonts/barlow-OFL.txt');
  await other.evaluate(change, key);
  await other.close();
}

/** Fills the browser's storage until not one more character fits. */
const fill = (page: Page) =>
  page.evaluate(() => {
    for (let size = 8_000_000; size >= 1; size = Math.floor(size / 2)) {
      try {
        for (let part = 0; ; part += 1)
          localStorage.setItem(`fill ${size} ${part}`, 'x'.repeat(size));
      } catch {
        // No room for this size, so go on with half of it.
      }
    }
  });

test('a new player edits a bot, runs a match, watches it, fixes the line and runs it again', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Build with blocks' }).click();
  await expect(opponent(page)).toHaveValue('sentry');
  await expect(seed(page)).toHaveValue(/^[\da-f]{6}$/);

  // One change, with the mouse: Hunter now also shoots at walls.
  const blocks = workspace(page);
  await blocks.locator('.scan .blocklyEditableField').nth(1).click();
  await page.getByRole('option', { name: 'energy' }).click();
  await expect(page.locator('pre')).toContainText('else if scan is energy');
  await seed(page).fill('000004');
  await run(page).click();
  await expectReplay(page, '000004');
  await expect(page.getByRole('main')).toBeFocused();
  await expect(page).toHaveTitle('Hunter against Sentry · Bot Arena');
  const played = await heading(page).innerText();
  expect(played).toMatch(/Sentry|Draw/);

  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByText(/^Turn 2 of \d+$/)).toBeVisible();
  await page.getByRole('button', { name: 'Pause' }).click();
  await timeline(page).fill('5');
  const line = await edit(page).innerText();
  expect(line).toMatch(/^Edit line \d+$/);
  await edit(page).click();

  // The block of that line is selected, and the same match is ready to run.
  await expect(page.locator('.blocklyDraggable.blocklySelected')).toHaveCount(1);
  await expect(seed(page)).toHaveValue('000004');
  await expect(opponent(page)).toHaveValue('sentry');
  await run(page).click();
  await expectReplay(page, '000004');
  await expect(heading(page)).toHaveText(played);

  // Without the change, it's the design's Hunter again, and another match.
  await edit(page).click();
  await blocks.locator('.scan .blocklyEditableField').nth(1).click();
  await page.getByRole('option', { name: 'wall' }).click();
  await run(page).click();
  await expectReplay(page, '000004');
  await expect(heading(page)).toHaveText('You lost to Sentry on turn 27');
  await page.reload();
  await expect(heading(page)).toHaveText('You lost to Sentry on turn 27');
});

for (const editor of ['blocks', 'text'] as const) {
  test(`with a ${editor} script, everything works without a connection once it has loaded`, async ({
    page,
    context,
  }) => {
    await page.goto(`/workshop?bot=hunter&editor=${editor}`);
    await expect(run(page)).toBeVisible();
    await page.waitForLoadState('networkidle');
    await context.setOffline(true);
    const failed: string[] = [];
    page.on('requestfailed', (request) => failed.push(request.url()));
    const change = async (word: string) => {
      if (editor === 'text') {
        await code(page).press('ControlOrMeta+Home');
        await page.keyboard.type(`# ${word}\n`);
        return;
      }
      await workspace(page).locator('.scan .blocklyEditableField').first().click();
      await page.getByRole('option', { name: word }).click();
    };
    for (const word of ['energy', 'enemy']) {
      await change(word);
      await seed(page).fill('000004');
      await run(page).click();
      await expectReplay(page, '000004');
      await expect(page.locator('pre')).toContainText(word);
      await page.keyboard.press('Space');
      await expect(page.getByText(/^Turn 2 of \d+$/)).toBeVisible();
      await page.keyboard.press('End');
      await expect(page.getByText(/^Turn (\d+) of \1$/)).toBeVisible();
      await page.keyboard.press('ArrowLeft');
      // It opens in 3D, and the 2D grid is there too.
      await expect(canvas(page)).toHaveCount(1);
      await view(page, '2D grid').click();
      await expect(page.locator('[data-part=floor]')).toBeVisible();
      await view(page, '3D arena').click();
      await expect(canvas(page)).toHaveCount(1);
      await edit(page).click();
      await expect(seed(page)).toHaveValue('000004');
    }
    if (editor === 'blocks') {
      // Dragging has a cursor of its own, and another one over the list of blocks.
      const from = await boxOf(workspace(page).locator('.move.blocklyDraggable').last());
      await page.mouse.move(from.x + 12, from.y + 12);
      await page.mouse.down();
      await page.mouse.move(from.x + 60, from.y + 60, { steps: 4 });
      await page.mouse.move(80, 400, { steps: 4 });
      await page.mouse.up();
      await expect(page.getByText('13 of 500 nodes')).toBeVisible();
    }
    // Nothing was missing, not even a picture.
    expect(failed).toEqual([]);
    const missing = await page.evaluate(() =>
      [...document.fonts].filter(({ status }) => status !== 'loaded').map(({ family }) => family),
    );
    expect(missing).toEqual([]);
  });
}

test('a replay opened first also leads back to its editor without a connection', async ({
  page,
  context,
}) => {
  await open(page, '/workshop?bot=hunter&editor=text');
  await seed(page).fill('000004');
  await run(page).click();
  await expectReplay(page, '000004');
  await page.reload();
  await expectReplay(page, '000004');
  await page.waitForLoadState('networkidle');
  await context.setOffline(true);
  await timeline(page).fill('3');
  await edit(page).click();
  await expect(code(page)).toBeFocused();
  await run(page).click();
  await expectReplay(page, '000004');
});

const ARENA_FILE = /\/ArenaViewer-[^/]*\.js$/;

test('the 3D arena is downloaded only where there are matches', async ({ page }) => {
  const files: string[] = [];
  page.on('request', (request) => {
    if (ARENA_FILE.test(request.url())) files.push(request.url());
  });
  // The leaderboard asks the server, so `leaderboard.spec.ts` has the same check for it.
  for (const path of ['/', '/workshop', '/replays']) {
    await open(page, path);
    await page.waitForLoadState('networkidle');
    expect(files).toEqual([]);
  }
  await open(page, '/workshop?bot=hunter&editor=text');
  await expect.poll(() => files.length).toBe(1);
});

test('the 2D grid stays while the 3D arena loads, if it can’t be loaded, and until it can', async ({
  page,
}) => {
  await open(page, '/workshop?bot=hunter&editor=text');
  await seed(page).fill('000004');
  let answer: 'wait' | 'fail' | 'go on' = 'wait';
  const waiting: (() => void)[] = [];
  await page.route(ARENA_FILE, async (route) => {
    if (answer === 'wait') await new Promise<void>((resolve) => waiting.push(resolve));
    if (answer === 'fail') await route.abort();
    else await route.fallback();
  });
  await run(page).click();
  await expectReplay(page, '000004');
  // Asks for the file for the first time, since this page is new.
  await page.reload();
  await timeline(page).fill('5');
  await expect(view(page, '3D arena')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('The 3D arena is loading…')).toBeVisible();
  await expect(page.locator('[data-part=floor]')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => waiting.length).toBeGreaterThan(0);

  // Leaving meanwhile is fine, and so is coming back.
  await edit(page).click();
  await expect(run(page)).toBeVisible();
  await page.goBack();
  await expect(page.getByText('Turn 6 of 27', { exact: true })).toBeVisible();
  await expect(page.getByText('The 3D arena is loading…')).toBeVisible();
  // A player who no longer wants it hears nothing about it.
  await view(page, '2D grid').click();
  const isRefused = page.waitForEvent('requestfailed');
  answer = 'fail';
  for (const go of waiting.splice(0)) go();
  await isRefused;
  await expect(page.getByText('The 3D arena is loading…')).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await view(page, '3D arena').click();
  await expect(page.getByRole('alert')).toHaveText(/^The 3D arena couldn’t be loaded/);
  await expect(page.locator('[data-part=floor]')).toBeVisible();
  await expect(view(page, '2D grid')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Turn 6 of 27', { exact: true })).toBeVisible();

  answer = 'go on';
  await view(page, '3D arena').click();
  await expect(canvas(page)).toHaveCount(1);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByText('Turn 6 of 27', { exact: true })).toBeVisible();

  // Back and forward keep the turn and the view, and a reload starts again.
  await edit(page).click();
  await expect(run(page)).toBeVisible();
  await page.goBack();
  await expect(canvas(page)).toHaveCount(1);
  await expect(page.getByText('Turn 6 of 27', { exact: true })).toBeVisible();
  await view(page, '2D grid').click();
  await page.reload();
  await expect(canvas(page)).toHaveCount(1);
  await expect(page.getByText('Start of 27 turns')).toBeVisible();
});

test('a replay doesn’t show the 2D grid first if the 3D arena is there in a moment', async ({
  page,
}) => {
  await open(page, '/workshop?bot=hunter&editor=text');
  await seed(page).fill('000004');
  await run(page).click();
  await expectReplay(page, '000004');
  await expect(canvas(page)).toHaveCount(1);
  await page.route(ARENA_FILE, async (route) => {
    // Until the page has the grid, which it keeps hidden at first.
    await page.locator('[data-part=floor]').waitFor({ state: 'attached' });
    await route.fallback();
  });
  await page.addInitScript(() => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    new MutationObserver(() => {
      const floor = document.querySelector('[data-part=floor]');
      if (floor) seen.push(getComputedStyle(floor).visibility);
    }).observe(document, { childList: true, subtree: true });
  });
  await page.reload();
  await expect(canvas(page)).toHaveCount(1);
  const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
  // Later ones depend on how fast this computer is.
  expect(seen[0]).toBe('hidden');
});

test('a text script with errors, or without commands, says why it can’t run', async ({ page }) => {
  await store(page, { a: textScript('Mine', 'mvoe\nshot') });
  await open(page, '/workshop?script=a');
  const expectRefusal = async (reason: string) => {
    await expect(run(page)).toHaveAccessibleDescription(reason);
    await expect(panel(page).getByText(reason)).toBeVisible();
    await press(run(page));
    await expect(page).toHaveURL('/workshop?script=a');
    await seed(page).press('Enter');
    await expect(page).toHaveURL('/workshop?script=a');
    expect(await matchesIn(page)).toEqual([]);
  };
  await expectRefusal('Fix the 2 errors to run this bot.');
  await page.getByRole('button', { name: 'Change to move' }).click();
  await expectRefusal('Fix the error to run this bot.');
  await code(page).fill('# later');
  await expectRefusal('Type at least one command to run this bot.');
  await code(page).fill('');
  await expectRefusal('Type at least one command to run this bot.');
  // A warning doesn't keep it from running.
  await code(page).fill('loop { shoot } move');
  await expect(page.getByText('1 warning')).toBeVisible();
  await expect(run(page)).toHaveAccessibleDescription('');
  await run(page).click();
  await expect(heading(page)).toContainText('Sentry');
});

test('blocks with problems, or none at all, say why they can’t run', async ({ page }) => {
  const missing = { type: 'if', branches: [{ condition: null, body: [] }], else: null };
  const pieces = [
    { x: 36, y: 28, body: [missing] },
    { x: 400, y: 28, body: [{ type: 'move' }] },
  ];
  const empty = { astVersion: 1, body: [] };
  await store(page, {
    // Its last finished version could run, but isn't what the player sees.
    a: blockScript('Mine', { program: builtInPrograms.hunter, draft: { version: 1, pieces } }),
    b: blockScript('Empty', { program: empty }),
  });
  await open(page, '/workshop?script=a');
  await expect(run(page)).toHaveAccessibleDescription(
    'Fix the 2 problems with the blocks to run this bot.',
  );
  await press(run(page));
  await expect(page).toHaveURL('/workshop?script=a');
  /** Deletes the block of the problem that is listed last. */
  const deleteLast = async () => {
    await page.getByRole('button', { name: 'Show block' }).last().click();
    await expect(page.locator('.blocklySelected')).toHaveCount(1);
    await page.keyboard.press('Delete');
  };
  await deleteLast();
  await expect(run(page)).toHaveAccessibleDescription(
    'Fix the problem with the blocks to run this bot.',
  );
  await deleteLast();
  await expect(run(page)).toHaveAccessibleDescription('Add at least one block to run this bot.');

  await open(page, '/workshop?script=b');
  await expect(run(page)).toHaveAccessibleDescription('Add at least one block to run this bot.');
  await press(run(page));
  expect(await matchesIn(page)).toEqual([]);
});

test('a bad seed is explained when it’s tried, until it’s right', async ({ page }) => {
  await open(page, '/workshop?bot=hunter&editor=text');
  const only = 'A seed has only the digits 0 to 9 and the letters a to f, not';
  for (const [typed, reason] of [
    ['', 'Type a seed, or press Random to get one.'],
    ['8f3a2', 'A seed has exactly 6 digits or letters, but this one has 5.'],
    ['8f3a2c0', 'A seed has exactly 6 digits or letters, but this one has 7.'],
    ['8f3a2g', `${only} “g”.`],
    ['8f3 a2c', `${only} spaces.`],
  ] as const) {
    await seed(page).fill(typed);
    // Nothing is called wrong before that.
    if (typed === '') await expect(seed(page)).toHaveAccessibleDescription('');
    await run(page).click();
    await expect(seed(page)).toHaveAccessibleDescription(reason);
    await expect(panel(page).getByText(reason)).toBeVisible();
    await expect(seed(page)).toBeFocused();
    await expect(seed(page)).toHaveAttribute('aria-invalid', 'true');
  }
  expect(await matchesIn(page)).toEqual([]);
  await random(page).click();
  await expect(seed(page)).toHaveValue(/^[\da-f]{6}$/);
  await expect(seed(page)).toHaveAccessibleDescription('');

  await seed(page).fill('8f3a2');
  await seed(page).press('Enter');
  await expect(seed(page)).toHaveAttribute('aria-invalid', 'true');
  await seed(page).press('c');
  await expect(seed(page)).toHaveAttribute('aria-invalid', 'false');
  // As pasted from a message.
  await seed(page).fill(' 8F3A2C ');
  await seed(page).press('Enter');
  await expectReplay(page, '8f3a2c');
});

test('“Random” gives another seed, and “Last” the seed of the last match', async ({ page }) => {
  await store(page, { a: textScript('Mine', 'move'), b: textScript('Other', 'shoot') });
  await open(page, '/workshop?script=a');
  await expect(last(page)).toHaveAttribute('aria-disabled', 'true');
  const seeds = new Set([await seed(page).inputValue()]);
  await press(last(page));
  expect(seeds).toContain(await seed(page).inputValue());
  for (let press = 0; press < 5; press += 1) {
    await random(page).click();
    seeds.add(await seed(page).inputValue());
  }
  expect(seeds.size).toBeGreaterThan(4);

  await opponent(page).selectOption('Charger');
  await seed(page).fill('0000aa');
  await run(page).click();
  await expectReplay(page, '0000aa');

  // Another script starts with a seed of its own, but against the same opponent.
  await open(page, '/workshop?script=b');
  await expect(opponent(page)).toHaveValue('charger');
  await expect(seed(page)).not.toHaveValue('0000aa');
  await opponent(page).selectOption('Hunter');
  await last(page).click();
  await expect(seed(page)).toHaveValue('0000aa');
  // It's about the seed only.
  await expect(opponent(page)).toHaveValue('hunter');
  // The first script still has its own.
  await open(page, '/workshop?script=a');
  await expect(seed(page)).toHaveValue('0000aa');
  await expect(opponent(page)).toHaveValue('charger');
});

test('Back and Forward keep each match, its turn and its setup', async ({ page }) => {
  await open(page, '/workshop?bot=hunter&editor=text');
  await seed(page).fill('000004');
  await run(page).click();
  await expectReplay(page, '000004');
  await timeline(page).fill('26');
  await edit(page).click();
  await expect(code(page)).toBeFocused();
  await opponent(page).selectOption('Charger');
  await seed(page).fill('0000aa');
  await run(page).click();
  await expectReplay(page, '0000aa');
  await timeline(page).fill('7');

  await page.goBack();
  await expect(seed(page)).toHaveValue('0000aa');
  await expect(opponent(page)).toHaveValue('charger');
  await page.goBack();
  await expectReplay(page, '000004');
  await expect(page.getByText('Turn 26 of 27', { exact: true })).toBeVisible();
  await page.goBack();
  // The first visit to the editor, which ran the first match, by the link from the home page.
  await expect(page).toHaveURL('/workshop?bot=hunter&editor=text');
  await expect(seed(page)).toHaveValue('000004');
  await page.reload();
  await expect(seed(page)).toHaveValue('000004');
  await expect(opponent(page)).toHaveValue('sentry');
  for (let step = 0; step < 3; step += 1) await page.goForward();
  await expectReplay(page, '0000aa');
  expect(await matchesIn(page)).toHaveLength(2);
  expect(Object.keys(await stored(page)).filter((key) => key.startsWith(KEY))).toHaveLength(1);
});

test('“Edit line” in an older replay brings back that match, not the last one', async ({
  page,
}) => {
  await open(page, '/workshop?bot=hunter&editor=text');
  await seed(page).fill('000004');
  await run(page).click();
  await expectReplay(page, '000004');
  const older = page.url();
  await edit(page).click();
  await opponent(page).selectOption('Charger');
  await seed(page).fill('0000aa');
  await run(page).click();
  await expectReplay(page, '0000aa');
  await page.goto(older);
  for (const turn of ['0', '26']) {
    await timeline(page).fill(turn);
    await edit(page).click();
    await expect(seed(page)).toHaveValue('000004');
    await expect(opponent(page)).toHaveValue('sentry');
    await page.goBack();
  }
});

test('two quick clicks run one match and stay on it, and so do two on “Edit line”', async ({
  page,
}) => {
  await open(page, '/workshop?bot=hunter&editor=text');
  await run(page).dblclick();
  await expect(heading(page)).toContainText('Sentry');
  expect(await matchesIn(page)).toHaveLength(1);
  const address = page.url();

  // Now that everything is loaded, the other page is there by the second click. Each button is
  // moved to where the other one is, as they can be in some windows.
  await page.addStyleTag({
    content:
      'main form button[type=submit], main section a { position: fixed !important; inset: 300px auto auto 900px; width: 200px }',
  });
  await edit(page).dblclick();
  await expect(run(page)).toBeVisible();
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(done)));
  await expect(run(page)).toBeVisible();
  expect(await matchesIn(page)).toHaveLength(1);
  await run(page).dblclick();
  await expect(edit(page)).toBeVisible();
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(done)));
  await expect(edit(page)).toBeVisible();
  expect(await matchesIn(page)).toHaveLength(2);
  expect(page.url()).not.toBe(address);
});

test('the last change to the blocks is in the match, however soon it’s run', async ({ page }) => {
  const program = {
    astVersion: 1,
    body: [
      { id: 1, type: 'shoot' },
      { id: 2, type: 'move' },
    ],
  };
  await store(page, { a: blockScript('Mine', { program }) });
  await open(page, '/workshop?script=a');
  const blocks = workspace(page).locator('.blocklyDraggable');
  /** Both in one task, so that Blockly has no time to tell of the first. */
  const deleteAndRun = () =>
    page.evaluate(() => {
      const press = { key: 'Delete', keyCode: 46, bubbles: true };
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', press));
      document.querySelector<HTMLElement>('form button[type=submit]')?.click();
    });
  await blocks.last().click();
  await deleteAndRun();
  await expect(heading(page)).toContainText('Sentry');
  await expect(page.locator('pre')).toHaveText('shoot');

  // If that leaves nothing to run, nothing runs.
  await edit(page).click();
  await blocks.last().click();
  await deleteAndRun();
  await expect(run(page)).toHaveAccessibleDescription('Add at least one block to run this bot.');
  expect(await matchesIn(page)).toHaveLength(1);
});

test('a script changed in another tab is shown before it can run', async ({ page }) => {
  await store(page, { a: blockScript('Mine') });
  // This tab doesn't hear of the other's change until it makes one.
  await page.addInitScript(() => {
    window.addEventListener('storage', (event) => {
      event.stopImmediatePropagation();
    });
  });
  await open(page, '/workshop?script=a');
  await workspace(page).locator('.shoot.blocklyDraggable').click();
  await elsewhere(
    page,
    (key) => {
      const data = JSON.parse(localStorage.getItem(key) ?? '') as { content: unknown };
      data.content = {
        type: 'blocks',
        program: { astVersion: 1, body: [{ id: 1, type: 'move' }] },
      };
      localStorage.setItem(key, JSON.stringify(data));
    },
    `${KEY}a`,
  );
  await page.evaluate(() => {
    const press = { key: 'Delete', keyCode: 46, bubbles: true };
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', press));
    document.querySelector<HTMLElement>('form button[type=submit]')?.click();
  });
  await expect(page.getByRole('alert')).toContainText('Yours is saved as a separate script.');
  expect(await matchesIn(page)).toEqual([]);
  await run(page).click();
  await expect(page.locator('pre')).toHaveText('move');
});

test('a replay outlives its script, and the script can be saved again with the same match', async ({
  page,
}) => {
  await store(page, { a: textScript('Mine', 'loop { move }') });
  await open(page, '/workshop?script=a');
  await seed(page).fill('000004');
  await run(page).click();
  await expectReplay(page, '000004');
  await elsewhere(
    page,
    (key) => {
      localStorage.removeItem(key);
    },
    `${KEY}a`,
  );
  await timeline(page).fill('3');
  await edit(page).click();
  await page.getByRole('button', { name: 'Save it again' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(seed(page)).toHaveValue('000004');

  await page.goBack();
  await page.reload();
  await expect(page.locator('pre')).toContainText('loop { move }');
  await expect(page.getByText('This script is no longer in this browser')).toBeVisible();
  await expect(edit(page)).toHaveCount(0);
});

test('a replay that isn’t there, or can’t be read, says so and leads on', async ({ page }) => {
  await open(page, '/workshop?bot=hunter&editor=blocks');
  await seed(page).fill('000004');
  await run(page).click();
  await expectReplay(page, '000004');
  const address = page.url();
  const [key = ''] = await matchesIn(page);
  const good = (await stored(page))[key] ?? '';
  const set = async (value: string | null) => {
    await page.evaluate(
      ([name, data]) => {
        if (data === null) localStorage.removeItem(name);
        else localStorage.setItem(name, data);
      },
      [key, value] as const,
    );
    await page.goto(address);
  };
  for (const [value, title, message] of [
    [null, 'Replay not found', 'which keeps the last 10'],
    [good.slice(1), 'This replay can’t be shown', 'Its stored data is damaged'],
    [good.replace('"format":1', '"format":2'), 'This replay can’t be shown', 'A newer version'],
    [
      good.replace('"opponent":"sentry"', '"opponent":"retired"'),
      'This replay can’t be shown',
      'no longer has the bot',
    ],
  ] as const) {
    await set(value);
    await expect(heading(page)).toHaveText(title);
    await expect(page.getByRole('main')).toContainText(message);
    await expect(page.getByRole('link', { name: 'Choose a bot' })).toBeVisible();
  }
  // As if Sentry or the rules had changed since.
  await set(good.replace(/"checksum":"\w+"/, '"checksum":"00000000"'));
  await expect(page.getByRole('main')).toContainText('The game has changed since this match');
  await page.getByRole('link', { name: 'Open your script' }).click();
  await expect(seed(page)).toHaveValue('000004');
  await run(page).click();
  await expect(heading(page)).toHaveText('You lost to Sentry on turn 27');
  await page.goto('/replays/practice/..%2F..%2F%3Cb%3E');
  await expect(heading(page)).toHaveText('Replay not found');
});

test('the Replays page lists every match that is kept, the newest first', async ({ page }) => {
  const names = ['W'.repeat(40), 'مرحبا بوت', 'Mine', 'Mine'];
  await store(page, {
    a: textScript(names[0] ?? '', 'move'),
    b: textScript(names[1] ?? '', 'loop { shoot }'),
    c: textScript('Mine', 'loop { if scan is enemy { shoot } else { turn right } }'),
  });
  await open(page, '/replays');
  await expect(page.getByText('There are no practice matches to watch yet.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Choose a bot' })).toHaveAttribute('href', '/');
  for (const [index, id] of ['a', 'b', 'c', 'c'].entries()) {
    await open(page, `/workshop?script=${id}`);
    await seed(page).fill(`0000a${index}`);
    await run(page).click();
    await expectReplay(page, `0000a${index}`);
  }
  const result = await heading(page).innerText();
  await page.getByRole('navigation').getByRole('link', { name: 'Replays' }).click();
  const table = page.getByRole('table', { name: 'Practice matches' });
  const rows = table.getByRole('row').filter({ has: page.getByRole('cell') });
  await expect(rows).toHaveCount(4);
  for (const [index, name] of names.toReversed().entries()) {
    const row = rows.nth(index);
    await expect(row.getByRole('rowheader')).toHaveText(`${name} against Sentry`);
    await expect(row).toContainText(`0000a${3 - index}`);
    await expect(row).toContainText(/(Win|Draw|Loss) (on turn \d+|at the turn limit)/);
    // For someone who can't see the row beside it.
    await expect(row.getByRole('link')).toHaveAccessibleName(
      new RegExp(`^Watch ${name} against Sentry, seed 0000a${3 - index}, `),
    );
  }
  // The same as the replay says itself.
  const [, turn = ''] = /on turn (\d+)$/.exec(result) ?? [];
  await expect(rows.first()).toContainText(
    turn === '200' ? 'at the turn limit' : `on turn ${turn}`,
  );
  for (const width of [1280, 800, 390]) {
    await page.setViewportSize({ width, height: 720 });
    expect(await layoutProblems(page), String(width)).toEqual([]);
  }
  expect(await textSmallerThan(page, 15)).toEqual([]);

  // Two tries side by side: one, back, and the other.
  for (const index of [2, 0]) {
    await rows.nth(index).getByRole('link').click();
    await expectReplay(page, `0000a${3 - index}`);
    await page.goBack();
    await expect(rows).toHaveCount(4);
  }
  // Another tab runs one, or loses one.
  const [key = ''] = await matchesIn(page);
  await elsewhere(
    page,
    (name) => {
      localStorage.removeItem(name);
    },
    key,
  );
  await expect(rows).toHaveCount(3);
});

test('the Replays page copes with whatever storage holds, or without it', async ({ page }) => {
  await open(page, '/workshop?bot=hunter&editor=text');
  await seed(page).fill('000004');
  await run(page).click();
  await expectReplay(page, '000004');
  const [key = ''] = await matchesIn(page);
  const good = (await stored(page))[key] ?? '';
  const others = [
    good.slice(1),
    '',
    'null',
    good.replace('"format":1', '"format":2'),
    good.replace('"opponent":"sentry"', '"opponent":"retired"'),
  ];
  const changed = good
    .replace(/"checksum":"\w+"/, '"checksum":"00000000"')
    .replace(/"playedAt":\d+/, `"playedAt":${Number.MAX_SAFE_INTEGER}`);
  await page.evaluate(
    ([prefix, bad, odd]) => {
      for (const [index, value] of bad.entries())
        localStorage.setItem(`${prefix}bad${index}`, value);
      localStorage.setItem(`${prefix}odd`, odd);
    },
    [MATCH_KEY, others, changed] as const,
  );
  await open(page, '/replays');
  const rows = page.getByRole('table').getByRole('row');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(1)).toContainText('The game has changed');
  await expect(rows.nth(1)).toContainText('Unknown');
  await expect(rows.nth(2)).toContainText('Loss on turn 27');
  await expect(page.getByText('5 more matches in this browser can’t be shown')).toBeVisible();
  // Looking changes nothing.
  expect(await matchesIn(page)).toHaveLength(7);
  await rows.nth(1).getByRole('link').click();
  await expect(page.getByRole('main')).toContainText('The game has changed since this match');

  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get: () => {
        throw new DOMException('Blocked', 'SecurityError');
      },
    });
  });
  await open(page, '/replays');
  await expect(page.getByText('This browser doesn’t let the game store anything')).toBeVisible();
  await expect(page.getByText('There are no practice matches to watch yet.')).toBeVisible();
  await open(page, '/workshop?bot=hunter&editor=text');
  await run(page).click();
  await expect(timeline(page)).toBeVisible();
  await page.getByRole('navigation').getByRole('link', { name: 'Replays' }).click();
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(1)).toContainText('not saved');
});

test('full storage keeps the scripts, and says that the match isn’t saved', async ({ page }) => {
  await open(page, '/workshop?bot=hunter&editor=text');
  await seed(page).fill('0000aa');
  await run(page).click();
  await expectReplay(page, '0000aa');
  expect(await matchesIn(page)).toHaveLength(1);
  await edit(page).click();
  await fill(page);

  // The script needs more room now, and takes it from the older match.
  await code(page).fill(`${'# a longer script\n'.repeat(20)}move`);
  await expect(page.getByText('Text script, saved in this browser')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(await matchesIn(page)).toHaveLength(0);
  const saved = Object.entries(await stored(page)).filter(([key]) => key.startsWith(KEY));
  expect(JSON.stringify(saved)).toContain('a longer script');

  await fill(page);
  await run(page).click();
  await expect(page.getByRole('alert')).toContainText('so this match isn’t saved.');
  await expect(page.getByRole('alert')).toContainText('no room left for the game');
  await expect(timeline(page)).toBeVisible();
  // It lasts as long as the page.
  await timeline(page).fill('3');
  await edit(page).click();
  await expect(code(page)).toBeVisible();
  await page.goBack();
  await expect(page.getByText(/^Turn 3 of \d+$/)).toBeVisible();
  await page.reload();
  await expect(heading(page)).toHaveText('Replay not found');
  expect(Object.entries(await stored(page)).filter(([key]) => key.startsWith(KEY))).toEqual(saved);
});

test('blocked storage still lets a player run and watch a match', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get: () => {
        throw new DOMException('Blocked', 'SecurityError');
      },
    });
  });
  await open(page, '/workshop?bot=hunter&editor=blocks');
  await seed(page).fill('000004');
  await run(page).click();
  await expectReplay(page, '000004');
  await expect(page.getByRole('alert')).toContainText('doesn’t let the game store anything');
  // The script goes too, and the player may only be here for the replay.
  await expect(page.getByRole('alert')).toContainText('the latest version of your script');
  await timeline(page).fill('26');
  await edit(page).click();
  await expect(seed(page)).toHaveValue('000004');
  await run(page).click();
  await expect(heading(page)).toHaveText('You lost to Sentry on turn 27');
});

test('a replay says so if only the script isn’t saved', async ({ page }) => {
  await store(page, { a: textScript('Mine', 'move') });
  await open(page, '/workshop?script=a');
  await run(page).click();
  await expect(timeline(page)).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await edit(page).click();
  // Pasted by mistake, say.
  await code(page).fill('x'.repeat(300_000));
  await expect(page.getByRole('alert')).toContainText('is too big to save');
  await page.goBack();
  await expect(timeline(page)).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('is too big to save');
  expect(await matchesIn(page)).toHaveLength(1);
});

test('deleting a script says that its matches keep a copy, if there are any', async ({ page }) => {
  await store(page, { a: textScript('Mine', 'move'), b: textScript('Other', 'shoot') });
  await open(page, '/workshop?script=a');
  await run(page).click();
  await expect(timeline(page)).toBeVisible();
  await open(page, '/workshop');
  for (const [name, count] of [
    ['Mine', 1],
    ['Other', 0],
  ] as const) {
    await page.getByRole('button', { name: `Delete ${name}` }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('You can’t undo this.');
    await expect(dialog.getByText('keep a copy in this browser')).toHaveCount(count);
    await dialog.getByRole('button', { name: 'Cancel' }).click();
  }
});

test('a replay that can’t be downloaded says so, and the match is still there after', async ({
  page,
}) => {
  const files = /\/assets\/replays-.*\.js$/;
  let asked = 0;
  await page.route(files, (route) => {
    asked += 1;
    return route.abort();
  });
  await open(page, '/workshop?bot=hunter&editor=text');
  await expect.poll(() => asked).toBeGreaterThan(0);
  await seed(page).fill('0000aa');
  await run(page).click();
  await expect(page.getByRole('alert')).toContainText('The replay couldn’t be shown.');
  // The editor isn't taken down with it.
  await page.goBack();
  await expect(code(page)).toBeVisible();
  await page.goForward();
  await page.unroute(files);
  await page.getByRole('button', { name: 'Refresh the page' }).click();
  await expectReplay(page, '0000aa');
});

test.describe('by keyboard and touch', () => {
  test.use({ hasTouch: true });

  test('a match can be set up, run, watched and run again by keyboard', async ({ page }) => {
    await open(page, '/workshop?bot=hunter&editor=text');
    await opponent(page).focus();
    // The arrows open the list on some systems.
    await page.keyboard.press('h');
    await expect(opponent(page)).toHaveValue('hunter');
    await page.keyboard.press('Tab');
    await expect(seed(page)).toBeFocused();
    const before = await seed(page).inputValue();
    for (const button of [random(page), last(page), run(page)]) {
      await page.keyboard.press('Tab');
      await expect(button).toBeFocused();
    }
    await random(page).press('Space');
    await expect(seed(page)).not.toHaveValue(before);
    const chosen = await seed(page).inputValue();
    await run(page).press('Enter');
    await expectReplay(page, chosen);
    await page.keyboard.press('ArrowRight');
    await expect(page.getByText(/^Turn 1 of \d+$/)).toBeVisible();
    await edit(page).press('Enter');
    await expect(code(page)).toBeFocused();
    await seed(page).press('Enter');
    await expectReplay(page, chosen);
  });

  test('and by touch', async ({ page }) => {
    await open(page, '/workshop?bot=hunter&editor=blocks');
    await random(page).tap();
    const chosen = await seed(page).inputValue();
    await run(page).tap();
    await expectReplay(page, chosen);
    await page.getByRole('button', { name: 'Step forward' }).tap();
    await edit(page).tap();
    await random(page).tap();
    await expect(seed(page)).not.toHaveValue(chosen);
    await last(page).tap();
    await expect(seed(page)).toHaveValue(chosen);
    await run(page).tap();
    await expectReplay(page, chosen);
  });
});

test('a bot named like its opponent, or renamed since, is still told apart', async ({ page }) => {
  await store(page, { a: textScript('Sentry', 'loop { move }') });
  await open(page, '/workshop?script=a');
  await run(page).click();
  const health = page.getByRole('list', { name: 'Health' }).getByRole('listitem');
  await expect(health).toHaveText(['Sentry you3/3', 'Sentry built-in3/3']);
  await expect(page.locator('pre')).toContainText('loop { move }');
  await page.getByRole('button', { name: 'Show Sentry’s' }).click();
  await expect(page.locator('pre')).toContainText('scan is enemy');
  await elsewhere(
    page,
    (key) => {
      const data = localStorage.getItem(key) ?? '';
      localStorage.setItem(key, data.replace('Sentry', 'Mover'));
    },
    `${KEY}a`,
  );
  await page.reload();
  await expect(health.first()).toHaveText('Sentry you3/3');
  await edit(page).click();
  await expect(heading(page)).toHaveText('Mover');
});

/**
 * How long the page has kept the processor busy since it opened, in milliseconds. Not how long that
 * took: a busy machine also makes it wait, and here it waits even longer for its 3D picture, which
 * a player's graphics card draws at once. Only Chromium says.
 */
async function workMeter(page: Page) {
  const browser = await page.context().newCDPSession(page);
  await browser.send('Performance.enable', { timeDomain: 'threadTicks' });
  return async () => {
    const { metrics } = await browser.send('Performance.getMetrics');
    const work = metrics.find(({ name }) => name === 'TaskDuration');
    if (!work) throw new Error('This browser doesn’t say how long the page worked.');
    return work.value * 1000;
  };
}

test('the largest script on the longest match doesn’t hold up the page', async ({
  page,
  browserName,
}) => {
  // 491 nodes, 100 instructions on every turn, and as much text as fits.
  const text = `${fullText}\n#${'x'.repeat(10_240 - fullText.length - 2)}`;
  await store(page, { a: textScript('Mine', text) });
  await open(page, '/workshop?script=a');
  await page.waitForLoadState('networkidle');
  await seed(page).fill('000001');
  const worked = browserName === 'chromium' ? await workMeter(page) : () => 0;
  const waits: number[] = [];
  const works: number[] = [];
  for (let round = 0; round < 3; round += 1) {
    const before = await worked();
    waits.push(
      await page.evaluate(async () => {
        const start = performance.now();
        document.querySelector<HTMLElement>('form button[type=submit]')?.click();
        while (!document.querySelector('[aria-label=Replay]')) {
          await new Promise((done) => requestAnimationFrame(done));
        }
        const wait = performance.now() - start;
        // After the frame that shows it.
        await new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
        return wait;
      }),
    );
    works.push((await worked()) - before);
    await expect(page.getByText('Start of 200 turns')).toBeVisible();
    await page.goBack();
    await expect(run(page)).toBeVisible();
  }
  test.info().annotations.push({
    type: 'run to replay',
    description: `on the page after ${waits.join(', ')} ms, with ${works.join(', ')} ms of work`,
  });
  // About 40 ms each. The fastest ones, since a busy machine can hold up any of the others.
  expect(Math.min(...waits)).toBeLessThan(200);
  expect(Math.min(...works)).toBeLessThan(200);
});

for (const [width, height] of [
  [1440, 1000],
  [1280, 720],
  [1024, 768],
  [390, 740],
] as const) {
  test(`the panel fits, with every message, at ${width}x${height}`, async ({ page }) => {
    const missing = { type: 'if', branches: [{ condition: null, body: [] }], else: null };
    const draft = { version: 1, pieces: [{ x: 36, y: 28, body: [missing] }] };
    await page.setViewportSize({ width, height });
    const name = 'W'.repeat(40);
    await store(page, {
      a: blockScript(name),
      b: textScript(name, 'move'),
      c: blockScript(name, { program: builtInPrograms.hunter, draft }),
      d: textScript(name, 'mvoe'),
    });
    for (const id of ['a', 'b', 'c', 'd']) {
      await open(page, `/workshop?script=${id}`);
      // The site's header isn't made for phones yet.
      if (width < 500) await page.addStyleTag({ content: 'header { display: none !important }' });
      // The button is in view without scrolling, with a script that can run.
      const { bottom } = await boxOf(run(page));
      if (width >= 800 && id < 'c') expect(bottom).toBeLessThanOrEqual(height);
      await seed(page).fill('W'.repeat(100));
      await press(run(page));
      await expect(seed(page)).toHaveAttribute('aria-invalid', 'true');
      await page.evaluate(() => {
        scrollTo(0, 0);
      });
      await expect.poll(() => layoutProblems(page), id).toEqual([]);
      expect(await textSmallerThan(page, 15)).toEqual([]);
    }
  });
}
