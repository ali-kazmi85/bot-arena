// The block editor's screen: building, saving, copying and what the player is told.
import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { builtInPrograms, builtInBots, formatProgram } from '../../../packages/script/src/index.ts';
import {
  boxOf,
  KEY,
  layoutProblems,
  open,
  store,
  stored,
  textSmallerThan,
  watchLeaks,
} from './page.ts';

// The design's size.
test.use({ viewport: { width: 1440, height: 1000 } });

const text = (id: string) => builtInBots.find((bot) => bot.id === id)?.text ?? '';
const move = { astVersion: 1, body: [{ id: 1, type: 'move' }] };
const blockScript = (name: string, content: object = { program: move }) =>
  JSON.stringify({
    format: 'draft' in content ? 2 : 1,
    name,
    content: { type: 'blocks', ...content },
  });

const workspace = (page: Page) => page.getByRole('region', { name: 'Blocks workspace' });
const blocks = (page: Page, type: string) => workspace(page).locator(`.${type}.blocklyDraggable`);
const problems = (page: Page) => page.getByRole('region', { name: /problems? to fix/ });
const counter = (page: Page) => page.getByText(/ nodes, /);
const undo = (page: Page) => page.getByRole('button', { name: 'Undo' });

/** The panel's text has a line break after every line. */
const asText = (page: Page) => page.locator('pre');
const expectText = (page: Page, expected: string) =>
  expect.poll(async () => (await asText(page).textContent())?.trimEnd()).toBe(expected);

/** Drags a block out of the palette, so that its top left corner is at a point of the window. */
async function drag(page: Page, tile: string, to: { x: number; y: number }) {
  const label = page.locator('.blocklyFlyout').getByText(tile, { exact: true });
  // A long list of problems leaves less room for the palette, which then scrolls.
  const { bottom } = await boxOf(page.locator('.injectionDiv'));
  await page.mouse.move(100, 200);
  await expect(async () => {
    if ((await boxOf(label)).bottom <= bottom - 12) return;
    await page.mouse.wheel(0, 60);
    expect((await boxOf(label)).bottom).toBeLessThanOrEqual(bottom - 12);
  }).toPass({ intervals: [50] });
  const from = await boxOf(label);
  const [x, y] = [from.x + 4, from.y + 8];
  const edge = await boxOf(
    page.locator('.blocklyFlyout .blocklyDraggable', { hasText: tile.replaceAll(' ', '\u00a0') }),
  );
  const target = [to.x + x - edge.x, to.y + y - edge.y] as const;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(target[0] + 60, target[1] + 40, { steps: 6 });
  await page.mouse.move(target[0], target[1], { steps: 6 });
  await page.mouse.up();
}

/** Where a block is once the workspace has its new size, after the list of problems changed. */
async function resting(block: Locator) {
  let box = await boxOf(block);
  await expect(async () => {
    const before = box;
    box = await boxOf(block);
    expect(box).toEqual(before);
  }).toPass({ intervals: [100] });
  return box;
}

/** Where the inside of a `loop` or `if` starts, below its first row. */
async function inside(block: Locator) {
  const { x, y } = await boxOf(block.locator('> .blocklyPath').first());
  return { x: x + 22, y: y + 44 };
}

test('shows Hunter as the design does, without taking opening it for a change', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', ({ message }) => errors.push(message));
  await page.addInitScript(() => {
    const store = Reflect.get(Storage.prototype, 'setItem');
    Storage.prototype.setItem = function (...args) {
      console.log('stored');
      store.apply(this, args);
    };
  });
  let writes = 0;
  page.on('console', (entry) => {
    if (entry.text() === 'stored') writes += 1;
  });
  await open(page, '/workshop?bot=hunter&editor=blocks');
  await expect(counter(page)).toHaveText('14 of 500 nodes, 2 of 10 levels deep');
  await expectText(page, text('hunter'));
  for (const heading of ['Actions', 'Sensors', 'Logic']) {
    await expect(page.locator('.blocklyFlyout').getByText(heading, { exact: true })).toBeVisible();
  }
  const tiles = page.locator('.blocklyFlyout .blocklyDraggable');
  await expect(tiles).toHaveText(
    ['move', 'turn left or right', 'shoot', 'scan is …', 'radar is …', 'if, else', 'loop'].map(
      (name) => name.replaceAll(' ', '\u00a0'),
    ),
  );
  await expect(problems(page)).toHaveCount(0);

  // The parts are where the design has them. Its picture is 1650 pixels wide for a page of 1440.
  const edges = {
    palette: (await boxOf(page.locator('.blocklyFlyout'))).right,
    panel: (await boxOf(page.getByRole('complementary'))).x,
    zoom: (await boxOf(page.getByRole('button', { name: 'Zoom in' }))).right,
    script: (await boxOf(blocks(page, 'loop'))).x,
  };
  const design = { palette: 253, panel: 1238, zoom: 1201, script: 290 };
  for (const [part, edge] of Object.entries(design)) {
    const off = edges[part as keyof typeof edges] - (edge * 1440) / 1650;
    expect(Math.abs(off), part).toBeLessThan(12);
  }

  // The panel can take the focus, to scroll it, but typing changes nothing.
  await asText(page).click();
  await page.keyboard.type('shoot');
  await expectText(page, text('hunter'));
  await expect(asText(page)).toHaveJSProperty('isContentEditable', false);

  await page.getByRole('button', { name: 'Zoom in' }).click();
  const size = async () => (await boxOf(blocks(page, 'shoot'))).width;
  const [zoomed, tile] = [await size(), await boxOf(tiles.first())];
  await page.getByRole('button', { name: 'Zoom out' }).click();
  await expect.poll(size).toBeLessThan(zoomed);
  expect(await boxOf(tiles.first())).toEqual(tile);
  // Two frames, which is when Blockly tells of changes.
  await page.waitForTimeout(100);
  // Only the new copy of the bot.
  expect(writes).toBe(1);
  expect(errors).toEqual([]);
});

test('a player can build a bot from the palette, undo it step by step, and find it after a refresh', async ({
  page,
}) => {
  await store(page, { a: blockScript('Mine', { program: { astVersion: 1, body: [] } }) });
  await open(page, '/workshop?script=a');
  await expect(page.getByText('Drag blocks here to build your bot.')).toBeVisible();
  await expect(asText(page)).toHaveText('No blocks yet.');

  const steps = ['loop {\n}', 'loop {\n  if … {\n  }\n}', 'loop {\n  if scan is enemy {\n  }\n}'];
  steps.push('loop {\n  if scan is enemy {\n    shoot\n  }\n}');
  await drag(page, 'loop', { x: 320, y: 200 });
  await expectText(page, steps[0] ?? '');
  await expect(page.getByText('Drag blocks here')).toHaveCount(0);
  await drag(page, 'if, else', await inside(blocks(page, 'loop')));
  await expectText(page, steps[1] ?? '');
  await expect(problems(page)).toContainText('“if” needs a condition.');
  const hole = await boxOf(blocks(page, 'if').locator('.blocklyOutlinePath'));
  await drag(page, 'scan is …', hole);
  await expectText(page, steps[2] ?? '');
  await expect(problems(page)).toHaveCount(0);
  await drag(page, 'shoot', await inside(blocks(page, 'if')));
  await expectText(page, steps[3] ?? '');
  await blocks(page, 'scan').locator('.blocklyEditableField').click();
  await page.getByRole('option', { name: 'wall' }).click();
  await expectText(page, 'loop {\n  if scan is wall {\n    shoot\n  }\n}');
  await expect(counter(page)).toHaveText('4 of 500 nodes, 2 of 10 levels deep');

  await page.reload();
  await expectText(page, 'loop {\n  if scan is wall {\n    shoot\n  }\n}');
  await blocks(page, 'scan').locator('.blocklyEditableField').click();
  await page.getByRole('option', { name: 'enemy' }).click();
  await expectText(page, steps[3] ?? '');
  await drag(page, 'move', { x: 700, y: 200 });
  await expect(problems(page)).toBeVisible();
  await undo(page).click();
  await expect(problems(page)).toHaveCount(0);
  await undo(page).click();
  await expectText(page, 'loop {\n  if scan is wall {\n    shoot\n  }\n}');
});

test('each drag is one step to undo', async ({ page }) => {
  await store(page, { a: blockScript('Mine', { program: { astVersion: 1, body: [] } }) });
  await open(page, '/workshop?script=a');
  await drag(page, 'loop', { x: 320, y: 200 });
  await expectText(page, 'loop {\n}');
  await drag(page, 'move', await inside(blocks(page, 'loop')));
  await expectText(page, 'loop {\n  move\n}');
  await drag(page, 'turn left or right', await inside(blocks(page, 'loop')));
  await expectText(page, 'loop {\n  turn left\n  move\n}');
  for (const before of ['loop {\n  move\n}', 'loop {\n}', 'No blocks yet.']) {
    await undo(page).click();
    await expectText(page, before);
  }
});

test('unfinished blocks survive a refresh, and are listed until they’re fixed', async ({
  page,
}) => {
  await open(page, '/workshop?bot=sentry&editor=blocks');
  await drag(page, 'move', { x: 760, y: 200 });
  await drag(page, 'move', { x: 760, y: 320 });
  await drag(page, 'radar is …', { x: 760, y: 440 });
  const messages = [
    '“move” isn’t joined to the rest of the script. Join it on, or delete it.',
    '“move” isn’t joined to the rest of the script. Join it on, or delete it.',
    '“radar is ahead” isn’t in an “if”. Put it in one, or delete it.',
  ];
  await expect(problems(page).getByRole('listitem').locator('p')).toHaveText(messages);
  await expect(problems(page).getByRole('heading')).toHaveText('3 problems to fix');
  // The script itself hasn't changed.
  await expectText(page, text('sentry'));

  const places = () =>
    workspace(page)
      .locator('.hasProblem')
      .evaluateAll((all) =>
        // Positions are saved in whole units.
        all.map((block) =>
          (block.getAttribute('transform') ?? '').replaceAll(/[\d.]+/g, (n) =>
            String(Math.round(Number(n))),
          ),
        ),
      );
  const before = await places();
  expect(before).toHaveLength(3);
  const saved = await stored(page);
  await page.reload();
  await expect(problems(page).getByRole('listitem').locator('p')).toHaveText(messages);
  expect(await places()).toEqual(before);
  await page.waitForTimeout(500);
  expect(await stored(page)).toEqual(saved);

  // Two messages can say the same, so each leads to its own block.
  for (const index of [1, 0]) {
    await problems(page).getByRole('button', { name: 'Show block' }).nth(index).click();
    const selected = workspace(page).locator('.hasProblem.blocklySelected');
    await expect(selected).toHaveAttribute('transform', before[index] ?? '');
    await expect(selected).toHaveCount(1);
  }
  const started = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export file' }).click();
  expect(await readFile(await (await started).path(), 'utf8')).toBe(text('sentry'));
  await expect(page.getByRole('alert')).toContainText('without your latest changes');

  // Deleted by keyboard and by dropping it on the palette.
  await problems(page).getByRole('button', { name: 'Show block' }).first().click();
  await page.keyboard.press('Delete');
  await expect(problems(page).getByRole('listitem')).toHaveCount(2);
  for (const type of ['radar', 'move']) {
    const { x, y } = await resting(workspace(page).locator(`.${type}.hasProblem`));
    await page.mouse.move(x + 24, y + 24);
    await page.mouse.down();
    await page.mouse.move(100, 400, { steps: 8 });
    await page.mouse.up();
  }
  await expect(problems(page)).toHaveCount(0);
  expect(Object.values(await stored(page))[0]).not.toContain('draft');
});

test('a block inside a collapsed one is shown when its problem is', async ({ page }) => {
  const program = { astVersion: 1, body: [] };
  const inner = { type: 'if', branches: [{ condition: null, body: [] }], else: null };
  const loop = { type: 'loop', count: null, body: [inner] };
  const draft = { version: 1, pieces: [{ x: 36, y: 28, body: [loop] }] };
  await store(page, { a: blockScript('Mine', { program, draft }) });
  await open(page, '/workshop?script=a');
  await workspace(page).getByText('loop', { exact: true }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Collapse Block' }).click();
  await expect(blocks(page, 'if')).toBeHidden();
  await problems(page).getByRole('button', { name: 'Show block' }).click();
  await expect(blocks(page, 'if')).toBeVisible();
  await expect(blocks(page, 'if')).toHaveClass(/blocklySelected/);
});

test('“Show block” scrolls to a block that is out of view', async ({ page }) => {
  const empty = { type: 'if', branches: [{ condition: null, body: [] }], else: null };
  const moves = (count: number) => Array.from({ length: count }, () => ({ type: 'move' }));
  const scan = { sensor: 'scan', value: 'wall' };
  const tall = {
    type: 'if',
    branches: [
      { condition: scan, body: moves(25) },
      { condition: null, body: [] },
    ],
    else: null,
  };
  const pieces = [
    { x: 36, y: 28, body: [empty, ...moves(20), empty, tall] },
    { x: 3000, y: 3000, body: [{ type: 'shoot' }] },
    { x: -900, y: 300, condition: scan },
  ];
  const draft = { version: 1, pieces };
  await store(page, { a: blockScript('Mine', { program: move, draft }) });
  await open(page, '/workshop?script=a');
  const show = problems(page).getByRole('button', { name: 'Show block' });
  await expect(show).toHaveCount(5);
  const area = await boxOf(page.locator('.injectionDiv'));
  const palette = await boxOf(page.locator('.blocklyFlyout'));
  const expectInView = (part: Locator) =>
    expect
      .poll(async () => {
        const { x, y, right, bottom } = await boxOf(part);
        const across = x >= palette.right && right <= area.right;
        return across && y >= area.y && bottom <= area.bottom;
      })
      .toBe(true);

  const ifs = workspace(page).locator('.if.hasProblem');
  const hole = (index: number) => ifs.nth(index).locator('> .blocklyOutlinePath');
  // The order leaves each one out of view until its own turn. The first is scrolled past again.
  for (const index of [1, 2, 0]) {
    await show.nth(index).click();
    await expectInView(hole(index));
  }
  for (const [type, message] of [
    ['scan', '“scan is wall”'],
    ['shoot', '“shoot”'],
  ] as const) {
    const block = workspace(page).locator(`.${type}.hasProblem`);
    await problems(page)
      .getByRole('listitem')
      .filter({ hasText: message })
      .getByRole('button')
      .click();
    await expectInView(block.locator('> .blocklyPath').first());
    await expect(block).toHaveClass(/blocklySelected/);
  }
});

/** Collapses the blocks of a script, and checks that “Show block” finds one with a problem. */
async function expectFound(page: Page, id: 'small' | 'big', index: number, isNested: boolean) {
  const moves = (count: number) => Array.from({ length: count }, () => ({ type: 'move' }));
  const scan = { sensor: 'scan', value: 'wall' };
  const full = { type: 'if', branches: [{ condition: scan, body: moves(10) }], else: null };
  const empty = {
    type: 'if',
    branches: [
      { condition: scan, body: moves(14) },
      { condition: null, body: moves(2) },
    ],
    else: null,
  };
  const loop = (...body: object[]) => ({ type: 'loop', count: null, body });
  // Eleven loops, one in the other, which is a level too many.
  let deep = loop(...moves(1));
  for (let level = 0; level < 10; level += 1) deep = loop(deep);
  const script = (id: string, ...pieces: object[]) => ({
    [id]: blockScript(id, { program: move, draft: { version: 1, pieces } }),
  });
  const long = loop(...moves(480));
  await store(page, {
    ...script(
      'small',
      { x: 36, y: 28, body: [full, full, empty, loop(full, empty), deep] },
      { x: 1500, y: 40, body: [loop(...moves(3))] },
      { x: 1500, y: 900, condition: scan },
    ),
    ...script('big', { x: 36, y: 28, body: [full, full, long] }),
  });

  const items = problems(page).getByRole('listitem');
  const selected = workspace(page).locator('.blocklyDraggable.blocklySelected');
  await open(page, `/workshop?script=${id}`);
  await expect(items).toHaveCount(id === 'small' ? 5 : 1);
  const message = await items.nth(index).locator('p').innerText();
  const ifs = blocks(page, 'if');
  const collapsed = workspace(page).locator('.blocklyDraggable.blocklyCollapsed');
  if (isNested) {
    await items.nth(index).getByRole('button').click();
    await expect(selected).toBeVisible();
    await page.keyboard.press('Shift+F10');
    await page.getByRole('menuitem', { name: 'Collapse Block', exact: true }).click();
    await expect(collapsed).toHaveCount(1);
  }
  await page.mouse.click(1000, 200, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Collapse Blocks' }).click();
  // Blockly collapses the blocks of each stack one after another. The menu leaves the ones in them.
  const outer = id === 'small' ? 7 : 3;
  await expect(collapsed).toHaveCount(outer + (isNested ? 1 : 0));
  await items.nth(index).getByRole('button').click();

  await expect(selected, message).toHaveCount(1);
  await expect(selected, message).toBeVisible();
  const isMissing = message.includes('needs a condition');
  const part = isMissing
    ? selected.locator('> .blocklyOutlinePath')
    : selected.locator('> .blocklyPath').first();
  await expect
    .poll(async () => {
      const box = await boxOf(part);
      const area = await boxOf(page.locator('.injectionDiv'));
      // A block can be taller than the workspace. Then its top is what shows.
      const bottom = Math.min(box.bottom, box.y + 60);
      return box.x >= 223 && box.right <= area.right && box.y >= area.y && bottom <= area.bottom;
    }, message)
    .toBe(true);
  // Those above it have nothing to do with it.
  for (const above of [0, 1]) {
    await expect(ifs.nth(above).locator('.move').first(), message).toBeHidden();
  }
}

for (const [name, id, index, isNested] of [
  ['an empty place', 'small', 0, false],
  ['an empty place in a collapsed block in another', 'small', 1, true],
  ['a loose stack', 'small', 2, false],
  ['a loose condition', 'small', 3, false],
  ['a level too many', 'small', 4, false],
  ['a block too many', 'big', 0, false],
] as const) {
  test(`“Show block” finds a problem after “Collapse Blocks”: ${name}`, async ({ page }) => {
    await expectFound(page, id, index, isNested);
  });
}

test('a draft that can’t be read falls back to the last finished script, with a message', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', ({ message }) => errors.push(message));
  const drafts = {
    damaged: { version: 1, pieces: [{ x: 1, y: 1, body: [{ type: 'jump' }] }] },
    newer: { version: 2, pieces: [] },
    big: { version: 1, pieces: [{ x: 1, y: 1, body: Array(3000).fill({ type: 'move' }) }] },
  };
  const scripts = Object.entries(drafts).map(([id, draft]) => {
    return [id, blockScript(id, { program: builtInPrograms.sentry, draft })] as const;
  });
  await store(page, Object.fromEntries(scripts));
  for (const [id, before] of scripts) {
    await open(page, `/workshop?script=${id}`);
    await expect(page.getByRole('alert')).toContainText('this is its last finished version');
    await expectText(page, text('sentry'));
    // Kept until the player changes something.
    expect((await stored(page))[KEY + id]).toBe(before);
  }
  await drag(page, 'move', { x: 700, y: 200 });
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.reload();
  await expect(problems(page).getByRole('listitem')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('a script is copied to a text script, unless it’s unfinished or too long', async ({
  page,
}) => {
  const branches = Array.from({ length: 499 }, (_, index) => ({
    condition: { id: index + 2, sensor: 'radar' as const, value: 'behind' as const },
    body: [],
  }));
  const body = [{ id: 1, type: 'if' as const, branches, else: null }];
  await store(page, {
    a: blockScript('Mine', { program: builtInPrograms.hunter }),
    big: blockScript('Big', { program: { astVersion: 1, body } }),
  });
  const copy = page.getByRole('button', { name: 'Copy to a text script' });
  const alert = page.getByRole('alert');

  await open(page, '/workshop?script=big');
  await copy.click();
  const { bytes } = formatProgram({ body });
  await expect(alert).toContainText(
    `it’s ${bytes.toLocaleString('en-US')} bytes, and the limit is 10,240.`,
  );
  await expect(asText(page).getByText('radar is behind')).toHaveCount(499);

  await open(page, '/workshop?script=a');
  await drag(page, 'move', { x: 760, y: 200 });
  await expect(problems(page)).toBeVisible();
  await copy.click();
  await expect(alert).toContainText('Fix the problems with the blocks first.');
  await undo(page).click();
  await expect(alert).toHaveCount(0);

  const before = (await stored(page))[`${KEY}a`];
  await copy.click();
  await expect(alert).toContainText('Copied to the text script “Mine”.');
  expect((await stored(page))[`${KEY}a`]).toBe(before);
  expect(Object.values(await stored(page))).toContain(
    JSON.stringify({ format: 1, name: 'Mine', content: { type: 'text', text: text('hunter') } }),
  );
  await alert.getByRole('link', { name: 'Open the text script' }).click();
  await expect(page.locator('h1 + p')).toHaveText('Text script, saved in this browser');
});

test('a change in a tab that is out of date goes to a copy', async ({ page }) => {
  await store(page, { a: blockScript('Mine') });
  // This tab doesn't hear of the other's change until it makes one. The listener has to be there
  // before the game's.
  await page.addInitScript(() => {
    window.addEventListener('storage', (event) => {
      event.stopImmediatePropagation();
    });
  });
  await open(page, '/workshop?script=a');
  const other = await page.context().newPage();
  await open(other, '/workshop?script=a');
  await drag(other, 'shoot', { x: 260, y: 214 });
  await expectText(other, 'move\nshoot');
  await drag(page, 'loop', { x: 700, y: 200 });
  await expect(page.getByRole('alert')).toContainText('Yours is saved as a separate script.');
  await expectText(page, 'move\nshoot');
  await page.getByRole('link', { name: 'Open your version' }).click();
  await expect(problems(page)).toContainText('“loop” isn’t joined');
  // Both are as they were left, and neither tab made a third.
  expect(Object.keys(await stored(page))).toHaveLength(2);
  await expectText(other, 'move\nshoot');
});

test('a change made just before leaving the page is kept', async ({ page }) => {
  await store(page, { a: blockScript('Mine'), b: blockScript('Other') });
  await open(page, '/workshop?script=a');
  await blocks(page, 'move').click();
  // Both in one task, so that Blockly has no time to tell of the first.
  await page.evaluate(() => {
    const press = { key: 'Delete', keyCode: 46, bubbles: true };
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', press));
    document.querySelector<HTMLElement>('aside a[href$="script=b"]')?.click();
  });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Other');
  expect((await stored(page))[`${KEY}a`]).toContain('"body":[]');
});

test('a change made just before a refresh is kept', async ({ page }) => {
  await store(page, { a: blockScript('Mine') });
  await open(page, '/workshop?script=a');
  await blocks(page, 'move').click();
  const reloaded = page.waitForEvent('load');
  await page.evaluate(() => {
    const press = { key: 'Delete', keyCode: 46, bubbles: true };
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', press));
    location.reload();
  });
  await reloaded;
  await expect(asText(page)).toHaveText('No blocks yet.');
});

test('the warning about an exported file goes away once the script changes', async ({ page }) => {
  await open(page, '/workshop?bot=sentry&editor=blocks');
  await drag(page, 'move', { x: 760, y: 200 });
  await expect(problems(page)).toBeVisible();
  await page.getByRole('button', { name: 'Export file' }).click();
  const warning = page.getByRole('alert').filter({ hasText: 'without your latest changes' });
  await expect(warning).toBeVisible();
  await undo(page).click();
  await expect(problems(page)).toHaveCount(0);
  await expect(warning).toHaveCount(0);
});

test('deleting everything asks first, in the game’s own dialog', async ({ page }) => {
  await open(page, '/workshop?bot=hunter&editor=blocks');
  const clear = async () => {
    await page.mouse.click(1000, 600, { button: 'right' });
    await page.getByRole('menuitem', { name: /Delete 14 Blocks/ }).click();
  };
  const dialog = page.getByRole('dialog', { name: 'Delete all 14 blocks?' });
  await clear();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toHaveCount(0);
  await expectText(page, text('hunter'));
  await clear();
  await dialog.getByRole('button', { name: 'Delete' }).click();
  await expect(asText(page)).toHaveText('No blocks yet.');
  await undo(page).click();
  await expectText(page, text('hunter'));
});

test('menus, lists and hints show whole at the edges of the workspace', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const loose = { sensor: 'radar', value: 'behind' };
  const pieces = [
    { x: 36, y: 28, body: move.body.map(({ type }) => ({ type })) },
    // Two near the edges, and more below to make a long list of problems.
    { x: 510, y: 90, condition: loose },
    {
      x: 380,
      y: 150,
      body: [{ type: 'if', branches: [{ condition: null, body: [] }], else: null }],
    },
    ...Array.from({ length: 9 }, (_, index) => ({ x: 300, y: 600 + index * 60, condition: loose })),
  ];
  await store(page, {
    a: blockScript('Mine', { program: move, draft: { version: 1, pieces } }),
    b: blockScript('Other', { program: builtInPrograms.hunter }),
  });

  /** What can't be seen and pressed at both of its ends. */
  const covered = (parts: Locator) =>
    parts.evaluateAll((all) =>
      all
        .filter((part) => {
          const { left, right, top, bottom } = part.getBoundingClientRect();
          return [left + 4, right - 4].some(
            (x) => !part.contains(document.elementFromPoint(x, (top + bottom) / 2)),
          );
        })
        .map((part) => part.textContent),
    );
  const items = page.getByRole('menuitem');
  const options = page.getByRole('option').and(page.locator('.blocklyMenuItem'));
  const expectWhole = async (parts: Locator, count: number) => {
    await expect(parts).toHaveCount(count);
    await expect.poll(() => covered(parts)).toEqual([]);
  };

  // With all the room there is, and then with little left above the list of problems.
  for (const id of ['b', 'a']) {
    await open(page, `/workshop?script=${id}`);
    // The list takes its room from the workspace.
    if (id === 'a') await expect(problems(page)).toBeVisible();
    const { right, bottom, y } = await boxOf(page.locator('.injectionDiv'));
    for (const point of [
      { x: right - 30, y: y + 40 },
      { x: 590, y: bottom - 20 },
      { x: right - 30, y: bottom - 20 },
    ]) {
      await page.mouse.click(point.x, point.y, { button: 'right' });
      await expectWhole(items, 6);
      await items.first().hover();
      // A press anywhere else on the page closes it.
      await page.getByRole('heading', { name: 'As text' }).click();
      await expect(items).toHaveCount(0);
    }
  }

  // The list of values is longer than the room below it.
  const radar = workspace(page).locator('.radar[transform="translate(510, 90)"]');
  await radar.locator('.blocklyEditableField').click();
  await expectWhole(options, 4);
  await options.last().click();
  await expect(options).toHaveCount(0);

  await radar.click({ button: 'right', position: { x: 30, y: 24 } });
  await expectWhole(items, 3);
  await page.keyboard.press('Escape');
  await expect(items).toHaveCount(0);
  await page.keyboard.press('m');
  const hint = page.locator('.blocklyToast');
  await expect(hint).toBeVisible();
  await expect.poll(() => covered(hint)).toEqual([]);
  const [box, area] = [await boxOf(hint), await boxOf(page.locator('.injectionDiv'))];
  expect(box.y).toBeGreaterThanOrEqual(area.y);
  expect(box.bottom).toBeLessThanOrEqual(area.bottom);
  await page.keyboard.press('Escape');

  await workspace(page).getByRole('button', { name: 'Add an “else”' }).hover();
  const tip = page.locator('.blocklyTooltipDiv');
  await expect(tip).toHaveText('Add an “else”');
  await expect.poll(() => covered(tip)).toEqual([]);
  expect((await boxOf(tip)).bottom).toBeGreaterThan(area.bottom);
  await page.mouse.move(500, area.y + 20);
  await expect(tip).toBeHidden();

  // Nothing is left behind when the editor closes with a menu open.
  await page.mouse.click(area.right - 30, area.bottom - 20, { button: 'right' });
  await expect(items).toHaveCount(6);
  await page.evaluate(() => {
    document.querySelector<HTMLElement>('aside a[href$="script=b"]')?.click();
  });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Other');
  await expect(items).toHaveCount(0);
  await expect(page.locator('.blocklyWidgetDiv')).toHaveCount(1);
});

test('a block that is being moved is cut off at the edges of the workspace', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const body = Array.from({ length: 40 }, (_, index) => ({ id: index + 1, type: 'move' }));
  await store(page, { a: blockScript('Mine', { program: { astVersion: 1, body } }) });
  await open(page, '/workshop?script=a');
  let area = await boxOf(page.locator('.injectionDiv'));
  const held = page.locator('.blocklyBlockDragSurface .blocklyDraggable');

  /** Whether a held block shows at each of these points of the window. */
  const heldAt = (points: { x: number; y: number }[]) =>
    page.evaluate((all) => {
      const style = document.createElement('style');
      // The layer lets the pointer through, which would hide it from this check.
      style.textContent = '.blocklyBlockDragSurface * { pointer-events: auto !important }';
      document.head.append(style);
      const found = all.map(({ x, y }) =>
        Boolean(document.elementFromPoint(x, y)?.closest('.blocklyBlockDragSurface')),
      );
      style.remove();
      return found;
    }, points);
  const items = page.getByRole('menuitem');
  const expectWholeMenu = async () => {
    await page.mouse.click(area.right - 30, area.bottom - 20, { button: 'right' });
    await expect(items).toHaveCount(6);
    const last = await boxOf(items.last());
    const first = await boxOf(items.first());
    for (const { x, y, right, bottom } of [first, last]) {
      for (const at of [x + 4, right - 4]) {
        const isShown = await page.evaluate(
          ([left, top]) =>
            Boolean(document.elementFromPoint(left, top)?.closest('[role=menuitem]')),
          [at, (y + bottom) / 2] as const,
        );
        expect(isShown).toBe(true);
      }
    }
    await page.keyboard.press('Escape');
    await expect(items).toHaveCount(0);
  };

  const edges = () => [
    { to: { x: area.right - 40, y: 300 }, inside: [-20, 0], outside: [20, 0] },
    { to: { x: 500, y: area.y + 10 }, inside: [0, 6], outside: [0, -6] },
    { to: { x: 500, y: area.bottom - 20 }, inside: [0, -10], outside: [0, 10] },
  ];
  const tile = page.locator('.blocklyFlyout').getByText('shoot', { exact: true });
  const blockAt = (index: number) =>
    blocks(page, 'move').nth(index).locator('> .blocklyPath').first();
  for (const from of ['palette', 'script']) {
    const part = from === 'palette' ? tile : blockAt(2);
    const start = await boxOf(part);
    const grab = { x: start.x + 6, y: start.y + (from === 'palette' ? 8 : 24) };
    await page.mouse.move(grab.x, grab.y);
    await page.mouse.down();
    if (from === 'palette') {
      // It shows all the way, also over the palette.
      await page.mouse.move(grab.x + 60, grab.y + 20, { steps: 5 });
      const over = await boxOf(held.first());
      expect(await heldAt([{ x: over.x + 20, y: over.y + 24 }])).toEqual([true]);
    }
    for (const { to, inside, outside } of edges()) {
      await page.mouse.move(to.x, to.y, { steps: 8 });
      const isRight = to.x > 500;
      const at = ([x = 0, y = 0]: number[]) => ({
        x: isRight ? area.right + x : to.x + 60 + x,
        y: isRight ? to.y : (to.y < 300 ? area.y : area.bottom) + y,
      });
      const box = await boxOf(held.first());
      // The block does go past the edge.
      const past = at(outside);
      expect(past.x > box.x && past.x < box.right && past.y > box.y && past.y < box.bottom).toBe(
        true,
      );
      expect(await heldAt([at(inside), past])).toEqual([true, false]);
    }
    await page.mouse.up();
    await expect(held).toHaveCount(0);
    // The list of problems takes room from the workspace.
    await expect(problems(page)).toBeVisible();
    area = await boxOf(page.locator('.injectionDiv'));
    await expectWholeMenu();
  }

  // By keyboard, with the view scrolled while the block is held.
  await undo(page).click();
  await expect(blockAt(2)).toBeVisible();
  await blockAt(0).click({ position: { x: 110, y: 24 } });
  await page.keyboard.press('m');
  await expect(held).not.toHaveCount(0);
  await page.mouse.move(700, 400);
  await expect(async () => {
    await page.mouse.wheel(0, 20);
    expect((await boxOf(held.first())).y).toBeLessThan(area.y - 10);
  }).toPass({ intervals: [100] });
  const { x } = await boxOf(held.first());
  const points = [-6, 6].map((y) => ({ x: x + 60, y: area.y + y }));
  expect(await heldAt(points)).toEqual([false, true]);
  await page.keyboard.press('Escape');
  await expect(held).toHaveCount(0);
  await expectWholeMenu();
});

test('the editor is loaded only where it’s used, and a failure is explained', async ({ page }) => {
  const files: string[] = [];
  page.on('request', (request) => files.push(request.url()));
  await open(page, '/');
  await page.waitForLoadState('networkidle');
  expect(files.filter((url) => /BlockEditor|WorkshopPage/.test(url))).toEqual([]);

  await page.route(/BlockEditor.*\.js$/, (route) => route.abort());
  await page.goto('/workshop?bot=hunter&editor=blocks');
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('The block editor couldn’t be shown.');
  await expect(alert).toContainText('If this one says “not saved”, export it first.');
  await expect(page.getByRole('button', { name: 'Export file' })).toBeVisible();
  await page.unroute(/BlockEditor.*\.js$/);
  await page.getByRole('button', { name: 'Refresh the page' }).click();
  await expect(counter(page)).toHaveText('14 of 500 nodes, 2 of 10 levels deep');
});

test('blocks go nowhere but this browser', async ({ page }) => {
  await store(page, { a: blockScript('Secret name') });
  const leaks = watchLeaks(page, ['/workshop?script=a']);
  await open(page, '/workshop?script=a');
  await drag(page, 'loop', { x: 700, y: 200 });
  await expect(problems(page)).toBeVisible();
  await page.getByRole('button', { name: 'Show block' }).click();
  await undo(page).click();
  await page.getByRole('button', { name: 'Copy to a text script' }).click();
  await expect(page.getByRole('alert')).toContainText('Copied to the text script');
  await page.waitForLoadState('networkidle');
  expect(leaks).toEqual([]);
});

test('the check for leaks finds a script in any part of a request', async ({ page }) => {
  await open(page, '/');
  const leaks = watchLeaks(page, []);
  const requests = ['/?q=loop%20move', '/fonts/barlow-OFL.txt?q=move', '/assets/move.js'];
  requests.push('/loop%20move', 'http://localhost:9/fonts/barlow-OFL.txt');
  await page.evaluate(async (urls) => {
    for (const url of urls) await fetch(url).catch(() => null);
    await fetch('/fonts/barlow-OFL.txt', { method: 'POST', body: 'move' }).catch(() => null);
    await fetch('/fonts/barlow-OFL.txt');
    console.log('move');
    new WebSocket(`ws://${location.host}/move`);
  }, requests);
  expect(leaks.filter((leak) => /^(GET|POST) /.test(leak))).toHaveLength(requests.length + 1);
  expect(leaks).toContain('move');
  await expect.poll(() => leaks.filter((leak) => leak.startsWith('ws:'))).toHaveLength(1);
});

test('the screen fits with problems and a long name, also on a phone', async ({ page }) => {
  const draft = {
    version: 1,
    pieces: [
      {
        x: 36,
        y: 28,
        body: [{ type: 'if', branches: [{ condition: null, body: [] }], else: null }],
      },
      { x: 36, y: 200, condition: { sensor: 'scan', value: 'wall' } },
    ],
  };
  await store(page, { a: blockScript('W'.repeat(40), { program: move, draft }) });
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 768 });
    await open(page, '/workshop?script=a');
    await expect(problems(page)).toBeVisible();
    // The site's header isn't made for phones yet.
    if (width === 390) await page.addStyleTag({ content: 'header { display: none !important }' });
    // The workspace takes its new size a moment later.
    await expect.poll(() => layoutProblems(page), `at ${width} px`).toEqual([]);
    expect(await textSmallerThan(page, 15)).toEqual([]);
    if (width === 390) continue;
    // Everything is in the window, without scrolling the page.
    expect((await boxOf(undo(page))).bottom).toBeLessThan(768);
  }
});
