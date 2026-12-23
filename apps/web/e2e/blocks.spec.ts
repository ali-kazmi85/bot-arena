// What the blocks do only in a real browser: drawing, typing, clicking, dragging and pasting.
import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { builtInPrograms, parseScript } from '../../../packages/script/src/index.ts';
import { test } from './blocksPage.ts';

/** Opens a script, given as text, and waits until it's drawn. */
async function show(page: Page, text: string): Promise<void> {
  const { program } = parseScript(text);
  if (!program) throw new Error('The script has errors.');
  await page.evaluate(async (script) => {
    const { Blockly, showProgram, workspace } = window.page;
    showProgram(script, workspace);
    await Blockly.renderManagement.finishQueuedRenders();
  }, program);
}

const read = (page: Page) => page.evaluate(() => window.page.readProgram(window.page.workspace));

/** Waits until the workspace has the script in `text`. */
const expectScript = (page: Page, text: string) =>
  expect.poll(async () => (await read(page)).program).toEqual(parseScript(text).program);

/** The player's blocks, without the palette. */
const canvas = (page: Page) => page.getByRole('region', { name: 'Blocks workspace' });
const blocks = (page: Page, type: string): Locator =>
  canvas(page).locator(`.${type}.blocklyDraggable`);
const button = (page: Page, name: string) =>
  canvas(page).getByRole('button', { name, exact: true });

/** Presses a shortcut. Blockly picks Ctrl or Cmd by the browser's name, not by the machine. */
async function shortcut(page: Page, key: string): Promise<void> {
  const mac = await page.evaluate(async () => {
    // Blockly records a change for undo in the frame after it, sooner than anyone can press a key.
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
    return navigator.userAgent.includes('Macintosh');
  });
  await page.keyboard.press(`${mac ? 'Meta' : 'Control'}+${key}`);
}

test('shows scripts in the design’s colors, with nothing from another site', async ({
  page,
  baseURL,
}) => {
  const problems: string[] = [];
  page.on('pageerror', ({ message }) => problems.push(message));
  page.on('console', (entry) => {
    if (entry.type() === 'error') problems.push(entry.text());
  });
  page.on('request', (request) => {
    if (!request.url().startsWith(`${baseURL}/`) && !request.url().startsWith('data:'))
      problems.push(request.url());
  });
  page.on('response', (response) => {
    if (response.status() >= 400) problems.push(response.url());
  });
  await page.reload();
  for (const program of Object.values(builtInPrograms)) {
    const result = await page.evaluate((script) => {
      const { readProgram, showProgram, workspace } = window.page;
      return [showProgram(script, workspace), readProgram(workspace).program];
    }, program);
    expect(result).toEqual([null, program]);
  }
  await show(page, 'loop { if scan is enemy { shoot } }');
  const styles = await page.evaluate(() => {
    const root = getComputedStyle(document.documentElement);
    return ['action', 'sensor', 'logic', 'logic-deep'].map((name) =>
      root.getPropertyValue(`--color-${name}`).trim(),
    );
  });
  const drawn = await page.evaluate(() => {
    const all = window.page.workspace.getAllBlocks(false);
    return ['shoot', 'scan', 'loop', 'if'].map((type) =>
      all.find((block) => block.type === type)?.getColour(),
    );
  });
  expect(drawn).toEqual(styles);
  // Blockly's styles name files that are only fetched when they're needed, such as cursors.
  const css = await page.locator('style').allTextContents();
  const files = css.join('').match(/url\([^)]*\.cur[^)]*\)/g) ?? [];
  expect(new Set(files)).toEqual(
    new Set(['url("/blockly/handdelete.cur")', 'url("/blockly/handclosed.cur")']),
  );
  expect(problems).toEqual([]);
});

test('shows long and deep scripts without a long wait', async ({ page }) => {
  await show(page, `${'loop{'.repeat(10)}${'}'.repeat(10)}`);
  await expectScript(page, `${'loop{'.repeat(10)}${'}'.repeat(10)}`);
  const started = performance.now();
  await show(page, 'move\n'.repeat(300));
  // Under a second. In Firefox it was 19 before the blocks were hidden while they're added.
  expect(performance.now() - started).toBeLessThan(9000);
  await expectScript(page, 'move\n'.repeat(300));
});

test('a loop takes only a count from 1 to 99', async ({ page }) => {
  await show(page, 'loop 42 { }');
  const box = page.locator('.blocklyHtmlInput');
  for (const [typed, valid] of [
    ['0', false],
    ['100', false],
    ['1.5', false],
    ['1e1', false],
    ['', false],
    ['٥', false],
    ['ten', false],
    ['1', true],
    ['99', true],
  ] as const) {
    const before = (await read(page)).program;
    await blocks(page, 'loop').locator('.blocklyEditableField').first().click();
    await box.fill(typed);
    await expect(box).toHaveClass(valid ? /^(?!.*blocklyInvalidInput)/ : /blocklyInvalidInput/);
    await box.press('Enter');
    await expect(box).toHaveCount(0);
    if (valid) await expectScript(page, `loop ${typed} { }`);
    else expect((await read(page)).program).toEqual(before);
  }
});

test('else if and else are added and removed with buttons, and undone', async ({ page }) => {
  await show(page, 'if scan is wall { move }');
  await button(page, 'Add an “else”').click();
  await expectScript(page, 'if scan is wall { move } else { }');
  await expect(button(page, 'Add an “else”')).toHaveCount(0);
  await button(page, 'Add an “else if”').click();
  await expect.poll(async () => (await read(page)).problems).toMatchObject([{ input: 'IF1' }]);
  await button(page, 'Remove this “else if”').click();
  await expectScript(page, 'if scan is wall { move } else { }');
  // Each press was one step, even though the first one here has the most to put back.
  await shortcut(page, 'z');
  await expect.poll(async () => (await read(page)).problems).toMatchObject([{ input: 'IF1' }]);
  await shortcut(page, 'z');
  await expectScript(page, 'if scan is wall { move } else { }');
  await shortcut(page, 'z');
  await expectScript(page, 'if scan is wall { move }');
});

test('the keyboard can press a button that then goes away', async ({ page }) => {
  await show(page, 'if scan is wall { }');
  await page.evaluate(() => {
    const { Blockly, workspace } = window.page;
    const fields = [...(workspace.getTopBlocks(false)[0]?.getFields() ?? [])];
    const last = fields.at(-1);
    if (last) Blockly.getFocusManager().focusNode(last);
  });
  await expect(button(page, 'Add an “else”')).toBeFocused();
  await page.keyboard.press('Enter');
  await expectScript(page, 'if scan is wall { } else { }');
  const focused = () =>
    page.evaluate(
      () =>
        window.page.Blockly.getFocusManager().getFocusedNode() ===
        window.page.workspace.getTopBlocks(false)[0],
    );
  await expect.poll(focused).toBe(true);
});

test('blocks dragged from the palette make a script', async ({ page }) => {
  await show(page, 'loop { }');
  // A palette block's own buttons do nothing.
  const paletteButtons = page.locator('.blocklyFlyout .if .blockButton');
  await paletteButtons.last().click();
  await expect(paletteButtons).toHaveText(['+\u00a0else\u00a0if', '+\u00a0else']);
  const palette = page.locator('.blocklyFlyout .move.blocklyDraggable');
  const from = await palette.boundingBox();
  const loop = await blocks(page, 'loop').boundingBox();
  if (!from || !loop) throw new Error('A block isn’t drawn.');
  await page.mouse.move(from.x + 12, from.y + 24);
  await page.mouse.down();
  await page.mouse.move(loop.x + 120, loop.y + 120, { steps: 5 });
  await page.mouse.move(loop.x + 32, loop.y + 78, { steps: 10 });
  // The block in the player's hand isn't in the script yet.
  const during = await read(page);
  expect(during).toMatchObject({ program: null, nodes: 1, problems: [{ input: null }] });
  await page.mouse.up();
  await expectScript(page, 'loop { move }');
});

test('copies are blocks of their own, and a collapsed block hides nothing', async ({ page }) => {
  await show(page, 'loop { if scan is wall { } else if radar is left { move } else { } }');
  await page.evaluate(() => {
    const { Blockly, workspace } = window.page;
    Blockly.getFocusManager().focusNode(workspace.getTopBlocks(false)[0] ?? workspace);
  });
  await shortcut(page, 'c');
  await shortcut(page, 'v');
  await expect(blocks(page, 'loop')).toHaveCount(2);
  const loose = '“loop” isn’t joined to the rest of the script. Join it on, or delete it.';
  expect((await read(page)).problems).toMatchObject([{ message: loose }]);
  // Joined on, the copy is a second loop.
  await page.evaluate(() => {
    const [first, copy] = window.page.workspace.getTopBlocks(true);
    if (copy?.previousConnection) first?.nextConnection?.connect(copy.previousConnection);
  });
  const twice = 'loop { if scan is wall { } else if radar is left { move } else { } }\n'.repeat(2);
  await expectScript(page, twice);

  for (const collapsed of [true, false]) {
    await page.evaluate(async (value) => {
      for (const block of window.page.workspace.getAllBlocks(false)) block.setCollapsed(value);
      await window.page.Blockly.renderManagement.finishQueuedRenders();
    }, collapsed);
    await expectScript(page, twice);
  }
  // A loop that repeats forever still hides the count it doesn't use.
  const shown = await page.evaluate(() =>
    window.page.workspace
      .getBlocksByType('loop')
      .map((loop) => loop.getField('COUNT')?.isVisible()),
  );
  expect(shown).toEqual([false, false]);
});
