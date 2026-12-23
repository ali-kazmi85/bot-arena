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
    // This server answers with the game's page if a file is missing, where the real one has a 404.
    const isPage = response.headers()['content-type']?.startsWith('text/html');
    const missing = isPage && !response.url().endsWith('/blocks-test');
    if (response.status() >= 400 || missing) problems.push(response.url());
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
  // The tick beside the chosen value is one of Blockly's own pictures.
  const picture = page.waitForResponse(/sprites\.svg$/);
  await blocks(page, 'scan').locator('.blocklyEditableField').click();
  expect((await picture).headers()['content-type']).toBe('image/svg+xml');
  await expect(page.locator('.blocklyMenuItemSelected .blocklyMenuItemCheckbox')).toBeVisible();
  await page.keyboard.press('Escape');
  // Its styles name others that are only fetched when they're needed, such as cursors.
  const css = (await page.locator('style').allTextContents()).join('');
  const files = new Set(
    [...css.matchAll(/url\("?([^)"]*\/blockly\/[^)"]*)/g)].map(([, url]) => url),
  );
  expect(files.size).toBe(3);
  for (const file of files) {
    const response = await page.request.get(file ?? '');
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).not.toContain('text/html');
  }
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

test('a count that is typed again isn’t shown as wrong', async ({ page }) => {
  await show(page, 'loop 5 { }');
  const box = page.locator('.blocklyHtmlInput');
  await blocks(page, 'loop').locator('.blocklyEditableField').first().click();
  await box.press('Backspace');
  await expect(box).toHaveClass(/blocklyInvalidInput/);
  await box.press('5');
  await expect(box).toHaveValue('5');
  await expect(box).not.toHaveClass(/blocklyInvalidInput/);
});

test('a caller’s options are added to the ones that every workspace has', async ({ page }) => {
  const options = await page.evaluate(() => {
    const place = document.createElement('div');
    place.style.cssText = 'position: fixed; inset: 0';
    document.body.append(place);
    const workspace = window.page.injectBlocks(place, { move: { wheel: true } });
    const { moveOptions, pathToMedia, comments, disable, hasTrashcan } = workspace.options;
    workspace.dispose();
    place.remove();
    return { moveOptions, pathToMedia, comments, disable, hasTrashcan };
  });
  expect(options).toMatchObject({
    moveOptions: { scrollbars: true, wheel: true },
    pathToMedia: '/blockly/',
    comments: false,
    disable: false,
    hasTrashcan: false,
  });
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
  // The palette's blocks have only a name. There's nothing in them to press.
  await expect(page.locator('.blocklyFlyout .if.blocklyDraggable')).toHaveText('if,\u00a0else');
  await expect(page.locator('.blocklyFlyout .blocklyEditableField:visible')).toHaveCount(0);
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

/** A script with an `if` of four parts. */
const four = `loop { if scan is enemy { shoot } else if scan is wall { turn right move }
  else if radar is left { turn left } else { move } }`;

interface Removal {
  name: string;
  script: string;
  /** Which “−” buttons to press, one after another. */
  presses: number[];
  /** How many blocks or stacks come loose. */
  loose: number;
  /** Where to put the script first, from the edges of what can be seen. */
  corner?: 'top right' | 'bottom left' | 'bottom right';
}
const removals: Removal[] = [
  { name: 'one from the middle', script: four, presses: [0], loose: 2 },
  { name: 'the last else if', script: four, presses: [1], loose: 2 },
  { name: 'the else', script: four, presses: [2], loose: 1 },
  { name: 'every part, one after another', script: four, presses: [0, 0, 0], loose: 5 },
  {
    name: 'one deep inside',
    script: `loop { loop 3 { if scan is wall { ${four} } } move }`,
    presses: [0],
    loose: 2,
  },
  { name: 'at the right edge', script: four, presses: [0, 0], loose: 4, corner: 'top right' },
  { name: 'at the bottom', script: four, presses: [0], loose: 2, corner: 'bottom left' },
  { name: 'in the far corner', script: four, presses: [0], loose: 2, corner: 'bottom right' },
];
for (const { name, script, presses, loose, corner } of removals) {
  test(`blocks from a removed part can be seen: ${name}`, async ({ page }) => {
    await show(page, script);
    await page.evaluate(async (place) => {
      const { Blockly, workspace } = window.page;
      const [block] = workspace.getTopBlocks(false);
      const view = workspace.getMetricsManager().getViewMetrics(true);
      if (!block || !place) return;
      const { width, height } = block.getHeightWidth();
      const x = place.includes('right') ? view.left + view.width - width - 10 : view.left + 10;
      const y = place.includes('bottom') ? view.top + view.height - height - 10 : view.top + 10;
      block.moveTo(new Blockly.utils.Coordinate(x, y));
      await Blockly.renderManagement.finishQueuedRenders();
    }, corner);

    for (const index of presses)
      await canvas(page).getByRole('button', { name: 'Remove this' }).nth(index).click();

    // Blockly moves blocks that are too close to others apart, a moment later.
    await page.waitForTimeout(500);
    const found = await page.evaluate(() => {
      const { workspace } = window.page;
      const view = workspace.getMetricsManager().getViewMetrics(true);
      const rects = workspace
        .getTopBlocks(false)
        .toSorted((a, b) => b.getDescendants(false).length - a.getDescendants(false).length)
        .map((block) => block.getBoundingRectangle());
      return {
        pieces: rects.length,
        overlapping: rects.filter((a) => rects.some((b) => a !== b && a.intersects(b))).length,
        // The script itself, which is the biggest, can be longer than the screen.
        outside: rects
          .slice(1)
          .filter(
            ({ left, right, top, bottom }) =>
              left < view.left ||
              top < view.top ||
              right > view.left + view.width ||
              bottom > view.top + view.height,
          ).length,
      };
    });
    expect(found).toEqual({ pieces: loose + 1, overlapping: 0, outside: 0 });

    for (let step = 0; step < presses.length; step += 1) await shortcut(page, 'z');
    await expectScript(page, script);
  });
}

test('blocks from a removed part that don’t fit are scrolled to', async ({ page }) => {
  await show(page, `if scan is wall { } else { ${'move '.repeat(30)} }`);
  await page.evaluate(async () => {
    const { Blockly, workspace } = window.page;
    const [script] = workspace.getTopBlocks(false);
    // With another block far to the left, Blockly doesn't scroll to the rest by itself.
    const other = workspace.newBlock('shoot');
    other.initSvg();
    const { left, top, width } = workspace.getMetricsManager().getViewMetrics(true);
    script?.moveTo(new Blockly.utils.Coordinate(left + width - 240, top + 10));
    other.moveTo(new Blockly.utils.Coordinate(left - 600, top + 10));
    other.render();
    await Blockly.renderManagement.finishQueuedRenders();
  });
  await button(page, 'Remove this “else”').click();
  const look = () =>
    page.evaluate(() => {
      const { workspace } = window.page;
      const view = workspace.getMetricsManager().getViewMetrics(true);
      const rects = workspace.getTopBlocks(false).map((block) => block.getBoundingRectangle());
      const [loose] = rects.toSorted((a, b) => b.bottom - b.top - (a.bottom - a.top));
      if (!loose || rects.length !== 3) return 'joined';
      if (rects.some((other) => other !== loose && other.intersects(loose))) return 'overlapping';
      const across = loose.left >= view.left && loose.right <= view.left + view.width;
      const down = loose.top >= view.top && loose.top < view.top + view.height / 2;
      return across && down ? 'seen' : 'outside';
    });
  await expect.poll(look).toBe('seen');
  await shortcut(page, 'z');
  await expect.poll(look).toBe('joined');
});

test('of many blocks that don’t fit, the first is scrolled to', async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 330 });
  await show(
    page,
    `if scan is wall { } else if radar is behind { ${'move '.repeat(30)} } else { shoot }`,
  );
  await page.evaluate(() => {
    window.page.workspace.setScale(1.5);
    window.page.workspace.scroll(0, 0);
  });
  await button(page, 'Remove this “else if”').click();
  const look = () =>
    page.evaluate(() => {
      const { workspace } = window.page;
      const view = workspace.getMetricsManager().getViewMetrics(true);
      return workspace
        .getTopBlocks(true)
        .filter(({ type }) => type !== 'if')
        .map((block) => {
          const { left, right, top, bottom } = block.getBoundingRectangle();
          const across = left >= view.left && right <= view.left + view.width;
          return across && top >= view.top && Math.min(bottom, top + 40) <= view.top + view.height;
        });
    });
  // The condition is above the stack, which starts in view and goes on below it.
  await expect.poll(look).toEqual([true, true]);
});

test('blocks from a removed part keep clear of an if that gets wider', async ({ page }) => {
  await show(page, 'if scan is wall { } else { move }');
  await page.evaluate(async () => {
    window.page.workspace.getBlocksByType('scan')[0]?.dispose(false);
    await window.page.Blockly.renderManagement.finishQueuedRenders();
  });
  // “+ else” comes back.
  await button(page, 'Remove this “else”').click();
  const gap = await page.evaluate(() => {
    const [a, b] = window.page.workspace
      .getTopBlocks(false)
      .map((block) => block.getBoundingRectangle())
      .toSorted((one, other) => one.left - other.left);
    return a && b ? b.left - a.right : 0;
  });
  expect(gap).toBeGreaterThan(30);
});

test('never makes a sound', async ({ page }) => {
  await show(page, 'move shoot');
  await page.evaluate(() => {
    AudioContext.prototype.createOscillator = () => {
      document.body.dataset['beeps'] = 'yes';
      throw new Error('There should be no sound.');
    };
  });
  await canvas(page).click({ position: { x: 700, y: 500 } });
  // Blockly beeps at most once in a tenth of a second, so each key gets its turn.
  const press = async (key: string) => {
    await page.keyboard.press(key);
    await page.waitForTimeout(150);
  };
  await press('Delete');
  await shortcut(page, 'c');
  await page.waitForTimeout(150);
  await blocks(page, 'move').click();
  await press('ArrowLeft');
  await page.locator('.blocklyFlyout .move.blocklyDraggable').click();
  await press('Delete');
  await press('ArrowLeft');
  await expect(page.locator('body')).not.toHaveAttribute('data-beeps');
});

test('the menu of an if has nothing about inputs', async ({ page }) => {
  await show(page, 'if scan is wall { } else { }');
  await canvas(page).getByText('if', { exact: true }).click({ button: 'right' });
  const menu = page.locator('.blocklyContextMenu');
  await expect(menu).toContainText('Collapse');
  await expect(menu).not.toContainText('Inputs');
});
