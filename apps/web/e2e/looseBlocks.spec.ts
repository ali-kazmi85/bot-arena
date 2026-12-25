// Blocks that aren't joined to the script: what lists them, how they're deleted, and that nothing
// moves meanwhile.
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  asText,
  blocks,
  blockScript,
  counter,
  drag,
  drawnAll,
  expectText,
  problems,
  undo,
  workspace,
} from './editorPage.ts';
import { boxOf, open, store, stored } from './page.ts';

test.use({ viewport: { width: 1280, height: 800 }, hasTouch: true });

const move = { type: 'move' };
const shoot = { type: 'shoot' };
const scan = { sensor: 'scan', value: 'wall' };
const loop = (...body: object[]) => ({ type: 'loop', count: null, body });
const script = { x: 36, y: 28, body: [loop(move, shoot, move, move)] };
const SCRIPT = 'loop {\n  move\n  shoot\n  move\n  move\n}';

const scriptWith = (...loose: object[]) =>
  blockScript('Mine', {
    program: { astVersion: 1, body: [] },
    draft: { version: 1, pieces: [script, ...loose] },
  });
async function openWith(page: Page, ...loose: object[]) {
  await store(page, { a: scriptWith(...loose) });
  await open(page, '/workshop?script=a');
  await expect(items(page)).toHaveCount(loose.length);
  await drawnAll(page);
}

const items = (page: Page) => problems(page).getByRole('listitem');
const deletes = (page: Page) => problems(page).getByRole('button', { name: /^Delete/ });
const shows = (page: Page) => problems(page).getByRole('button', { name: 'Show block' });
const bin = (page: Page) => page.getByText(/to delete (it|\d+ blocks)$/);
const area = (page: Page) => page.locator('.injectionDiv');
const palette = (page: Page) => page.locator('.blocklyFlyout');

/** Everything in the workspace, as Blockly drew it. */
const drawn = async (page: Page) => {
  await drawnAll(page);
  return workspace(page)
    .locator('.blocklyDraggable')
    .evaluateAll((all) =>
      all.map((block) => `${block.getAttribute('transform')} ${block.textContent}`).sort(),
    );
};

test('a loose block has a button that deletes it, and one Undo brings it back', async ({
  page,
}) => {
  await openWith(page, { x: 330, y: 60, body: [shoot] });
  await expect(problems(page).getByRole('heading')).toHaveText('1 problem to fix');
  await expect(deletes(page)).toHaveText('Delete block');
  await expect(deletes(page)).toHaveAccessibleDescription(
    '“shoot” isn’t joined to the rest of the script. Join it on, or delete it.',
  );
  expect((await listed(page)).buttons).toMatchObject([
    { name: 'Show block', isWhole: true, isInWindow: true },
    { name: 'Delete block', isWhole: true, isInWindow: true },
  ]);
  const before = await drawn(page);
  await deletes(page).click();
  await expect(problems(page)).toHaveCount(0);
  await expect(blocks(page, 'shoot')).toHaveCount(1);
  await expectText(page, SCRIPT);
  // It's saved at once, and nothing is unfinished any more.
  expect((await stored(page))['bot-arena:script:a']).not.toContain('draft');

  await undo(page).click();
  await expect(items(page)).toHaveCount(1);
  expect(await drawn(page)).toEqual(before);
  await expectText(page, SCRIPT);
  await page.reload();
  await expect(items(page)).toHaveCount(1);
  await expect(blocks(page, 'shoot')).toHaveCount(2);
});

test('with others joined to it, the button says how many go, and Undo brings back all', async ({
  page,
}) => {
  await openWith(
    page,
    { x: 330, y: 40, body: [loop(move, move), shoot] },
    { x: 330, y: 330, condition: scan },
  );
  await expect(deletes(page)).toHaveText(['Delete 4 blocks', 'Delete block']);
  const before = await drawn(page);
  // Collapsed, they still count.
  await workspace(page).getByText('loop', { exact: true }).last().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Collapse Block', exact: true }).click();
  await expect(deletes(page)).toHaveText(['Delete 4 blocks', 'Delete block']);
  await undo(page).click();
  expect(await drawn(page)).toEqual(before);
  await deletes(page).first().click();
  await expect(deletes(page)).toHaveText(['Delete block']);
  await expectText(page, SCRIPT);
  await expect(blocks(page, 'loop')).toHaveCount(1);
  await undo(page).click();
  await expect(deletes(page)).toHaveText(['Delete 4 blocks', 'Delete block']);
  expect(await drawn(page)).toEqual(before);
});

test('a problem with the script itself has no such button', async ({ page }) => {
  const empty = { type: 'if', branches: [{ condition: null, body: [move] }], else: null };
  await store(page, {
    a: blockScript('Mine', {
      program: { astVersion: 1, body: [] },
      draft: { version: 1, pieces: [{ x: 36, y: 28, body: [empty] }] },
    }),
  });
  await open(page, '/workshop?script=a');
  await expect(items(page)).toContainText('“if” needs a condition.');
  await expect(shows(page)).toHaveCount(1);
  await expect(deletes(page)).toHaveCount(0);
});

test('by keyboard, one press deletes one group, even if it’s held, and Undo works right away', async ({
  page,
}) => {
  await openWith(
    page,
    { x: 330, y: 40, body: [move] },
    { x: 330, y: 120, body: [shoot] },
    { x: 330, y: 200, condition: scan },
  );
  const holdEnter = async () => {
    for (let press = 0; press < 5; press += 1) await page.keyboard.down('Enter');
    await page.keyboard.up('Enter');
  };
  await deletes(page).first().focus();
  await holdEnter();
  await expect(items(page)).toHaveCount(2);
  await expect(problems(page).getByRole('heading')).toBeFocused();
  await expect(problems(page).getByRole('status')).toHaveText('2 problems to fix');
  await page.keyboard.press('Tab');
  await expect(shows(page).first()).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(deletes(page).first()).toBeFocused();
  await holdEnter();
  await expect(items(page)).toHaveCount(1);
  await deletes(page).first().focus();
  await holdEnter();
  await expect(problems(page)).toHaveCount(0);
  await expectText(page, SCRIPT);
  // The keyboard is in the workspace now, with Blockly's keys.
  for (const count of [1, 2, 3]) {
    await page.keyboard.press('Control+z');
    await expect(items(page)).toHaveCount(count);
  }
  await page.keyboard.press('Control+Shift+z');
  await expect(items(page)).toHaveCount(2);
  await expectText(page, SCRIPT);
});

test('a double click deletes one group, not the next one too', async ({ page }) => {
  await openWith(page, { x: 330, y: 40, body: [move] }, { x: 330, y: 120, body: [move] });
  // The list is at the bottom, so the one before takes the last one’s place.
  await deletes(page).last().dblclick();
  await expect(items(page)).toHaveCount(1);
  await page.waitForTimeout(100);
  await expect(items(page)).toHaveCount(1);
});

/** Whether the player can see and press both ends of the block that is selected. */
const isShown = (page: Page) =>
  workspace(page)
    .locator('.blocklySelected > .blocklyPath')
    .first()
    .evaluate((path) => {
      const { left, right, top, bottom } = path.getBoundingClientRect();
      const block = path.closest('.blocklyDraggable');
      return [left + 20, right - 20].every((x) =>
        block?.contains(document.elementFromPoint(x, (top + bottom) / 2)),
      );
    });

test('a loose block out of view is deleted without being shown, and one that is shown isn’t under the list', async ({
  page,
}) => {
  await openWith(
    page,
    { x: 3000, y: 3000, body: [shoot] },
    { x: -900, y: 300, condition: scan },
    // Where the list is.
    { x: 480, y: 480, body: [move] },
    ...Array.from({ length: 9 }, (_, index) => ({ x: 480, y: 700 + index * 80, condition: scan })),
  );
  for (const index of [2, 11, 0, 1]) {
    await shows(page).nth(index).click();
    await expect.poll(() => isShown(page), `block ${index}`).toBe(true);
  }
  // The last one is the one that is farthest away, and the view is on another now.
  await deletes(page).last().click();
  await expect(items(page)).toHaveCount(11);
  await expect(blocks(page, 'shoot')).toHaveCount(1);
  await undo(page).click();
  await expect(items(page)).toHaveCount(12);
  await expectText(page, SCRIPT);
});

test('“Show block” brings a block up from under the list, and not sideways if there’s room', async ({
  page,
}) => {
  await openWith(page, { x: 480, y: 480, body: [move] });
  const before = await boxOf(blocks(page, 'loop'));
  await shows(page).click();
  await expect.poll(() => isShown(page)).toBe(true);
  const after = await boxOf(blocks(page, 'loop'));
  expect(after.x).toBe(before.x);
  expect(after.y).toBeLessThan(before.y);
});

/** Presses the middle of a block and takes it a little way, without letting go. */
async function pickUp(page: Page, block: Locator) {
  const { x, y } = await boxOf(block.locator('> .blocklyPath').first());
  await page.mouse.move(x + 100, y + 24);
  await page.mouse.down();
  await page.mouse.move(x + 200, y + 60, { steps: 4 });
}

test('while blocks are dragged, the palette is a bin for them that says how many go', async ({
  page,
}) => {
  await openWith(page, { x: 330, y: 60, condition: scan });
  const before = await boxOf(palette(page));
  await expect(bin(page)).toHaveCount(0);
  // One from the middle of the script takes those below it along.
  await pickUp(page, blocks(page, 'shoot'));
  await expect(bin(page)).toHaveText('Drop here to delete 3 blocks');
  // Over all of it.
  const box = await boxOf(bin(page));
  expect([box.x, box.y, box.right, box.bottom]).toEqual([0, before.y, 223, before.bottom]);
  // The list is out of the way, but a screen reader isn't told of it again.
  await expect(problems(page)).toHaveCSS('opacity', '0');
  await page.mouse.move(100, 500, { steps: 4 });
  await expect(bin(page)).toHaveText('Let go to delete 3 blocks');
  await page.mouse.move(700, 500, { steps: 4 });
  await expect(bin(page)).toHaveText('Drop here to delete 3 blocks');
  await page.mouse.move(100, 500, { steps: 4 });
  await page.mouse.up();
  await expect(bin(page)).toHaveCount(0);
  await expect(problems(page)).toHaveCSS('opacity', '1');
  await expectText(page, 'loop {\n  move\n}');
  await undo(page).click();
  await expectText(page, SCRIPT);

  // A new block from the palette can go back.
  const tile = await boxOf(palette(page).getByText('move', { exact: true }));
  await page.mouse.move(tile.x + 4, tile.y + 8);
  await page.mouse.down();
  await page.mouse.move(700, 300, { steps: 4 });
  await expect(bin(page)).toHaveText('Drop here to delete it');
  await page.mouse.move(100, 300, { steps: 4 });
  await expect(bin(page)).toHaveText('Let go to delete it');
  await page.mouse.up();
  await expect(bin(page)).toHaveCount(0);
  await expect(items(page)).toHaveCount(1);
});

test('the bin goes away however a drag ends, and the script survives', async ({ page }) => {
  await openWith(page, { x: 330, y: 60, condition: scan });
  const settled = async () => {
    await expect(bin(page)).toHaveCount(0);
    await expect(problems(page)).toHaveCSS('opacity', '1');
    await expect(counter(page)).toHaveText('5 of 500 nodes, 1 of 10 levels deep');
    await expectText(page, SCRIPT);
  };
  // Out of the window, with the button let go there.
  await pickUp(page, blocks(page, 'scan'));
  await expect(bin(page)).toBeVisible();
  await page.mouse.move(700, 900, { steps: 3 });
  await page.mouse.up();
  await settled();
  await expect(items(page)).toHaveCount(1);
  await undo(page).click();

  // Escape doesn't end a drag. Letting go does.
  await pickUp(page, blocks(page, 'scan'));
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await settled();
  await expect(items(page)).toHaveCount(1);
  await undo(page).click();

  // In one jump, over in no time.
  const { x, y } = await boxOf(blocks(page, 'scan').locator('> .blocklyPath').first());
  await page.mouse.move(x + 20, y + 12);
  await page.mouse.down();
  await page.mouse.move(60, 400);
  await page.mouse.up();
  await expect(problems(page)).toHaveCount(0);
  await expect(bin(page)).toHaveCount(0);
  await undo(page).click();
  await settled();
  await expect(items(page)).toHaveCount(1);
});

test('moving a block with keys shows no bin, since it can’t be deleted there', async ({ page }) => {
  await openWith(page, { x: 330, y: 60, condition: scan });
  const held = page.locator('.blocklyBlockDragSurface .blocklyDraggable');
  for (const end of ['Escape', 'Enter']) {
    await shows(page).click();
    await expect(workspace(page).locator('.blocklySelected')).toHaveCount(1);
    await page.keyboard.press('m');
    await expect(held).not.toHaveCount(0);
    await page.keyboard.press('Control+ArrowRight');
    await expect(bin(page)).toHaveCount(0);
    await page.keyboard.press(end);
    await expect(held).toHaveCount(0);
    // After Escape, Blockly doesn't say that it's over.
    await expect(problems(page)).toHaveCSS('opacity', '1');
    await expect(items(page)).toHaveCount(1);
    await expectText(page, SCRIPT);
  }
  await page.keyboard.press('Delete');
  await expect(problems(page)).toHaveCount(0);
  await undo(page).click();
  await expect(items(page)).toHaveCount(1);
});

test('the bin and the button work by touch', async ({ page }) => {
  await openWith(page, { x: 330, y: 60, condition: scan });
  const client = await page.context().newCDPSession(page);
  const touch = (type: string, ...touchPoints: { x: number; y: number }[]) =>
    client.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints });
  /** Whether the page kept the browser from scrolling, for each move of a finger until now. */
  const kept = await page.evaluateHandle(() => {
    const moves: boolean[] = [];
    window.addEventListener('touchmove', (event) => moves.push(event.defaultPrevented));
    return moves;
  });
  const { x, y } = await boxOf(blocks(page, 'scan').locator('> .blocklyPath').first());
  await touch('touchStart', { x: x + 24, y: y + 12 });
  for (const at of [40, 80, 120]) await touch('touchMove', { x: x + 24 + at, y: y + at });
  await expect(bin(page)).toHaveText('Drop here to delete it');
  for (const at of [400, 200, 80]) await touch('touchMove', { x: at, y: 300 });
  await expect(bin(page)).toHaveText('Let go to delete it');
  await touch('touchEnd');
  // Or the browser, except on a Mac, would use up the next tap to stop scrolling.
  expect(new Set(await kept.jsonValue())).toEqual(new Set([true]));
  await expect(bin(page)).toHaveCount(0);
  await expect(problems(page)).toHaveCount(0);
  await undo(page).tap();
  await expect(items(page)).toHaveCount(1);
  await deletes(page).tap();
  await expect(problems(page)).toHaveCount(0);
  await undo(page).tap();
  await expect(items(page)).toHaveCount(1);
  await expectText(page, SCRIPT);
  // Beside the blocks, a finger scrolls as usual.
  await kept.evaluate((moves) => moves.splice(0));
  const title = await boxOf(page.getByRole('heading', { level: 1 }));
  await touch('touchStart', { x: title.x + 5, y: title.y + 5 });
  await touch('touchMove', { x: title.x + 5, y: title.y + 80 });
  await touch('touchEnd');
  expect(new Set(await kept.jsonValue())).toEqual(new Set([false]));
});

for (const [width, height] of [
  [1024, 768],
  [1280, 720],
  [1280, 800],
  [1440, 900],
  [390, 844],
] as const) {
  test(`at ${width}x${height}, problems that come and go move neither the palette nor the workspace`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const many = Array.from({ length: 12 }, (_, index) => ({
      x: 36,
      y: 400 + index * 80,
      condition: scan,
    }));
    // They have one name, since the line with it can wrap.
    await store(page, {
      none: blockScript('Mine'),
      one: scriptWith({ x: 36, y: 400, condition: scan }),
      many: scriptWith(...many),
    });
    /** Where something is on the page, which a phone's screen shows only a part of. */
    const placeOf = async (part: Locator) => {
      const { x, y, width: across, height: down } = await boxOf(part);
      return [x, y + (await page.evaluate(() => window.scrollY)), across, down].map(Math.round);
    };
    const places = async () => {
      await drawnAll(page);
      return {
        workspace: await placeOf(area(page)),
        palette: await placeOf(palette(page)),
        tile: await placeOf(palette(page).getByText('move', { exact: true })),
        undo: await placeOf(undo(page)),
      };
    };
    await open(page, '/workshop?script=none');
    const before = await places();
    for (const [id, count] of [
      ['one', 1],
      ['many', 12],
    ] as const) {
      await open(page, `/workshop?script=${id}`);
      await expect(items(page)).toHaveCount(count);
      expect(await places()).toEqual(before);
    }
    // While they go one after the other, too, and come back.
    const first = blocks(page, 'move').first();
    const block = await placeOf(first);
    for (const left of [11, 10, 9]) {
      await deletes(page).last().click();
      await expect(items(page)).toHaveCount(left);
      expect(await places()).toEqual(before);
      expect(await placeOf(first)).toEqual(block);
    }
    await open(page, '/workshop?script=one');
    await deletes(page).click();
    await expect(problems(page)).toHaveCount(0);
    expect(await places()).toEqual(before);
    await undo(page).click();
    await expect(items(page)).toHaveCount(1);
    expect(await places()).toEqual(before);
  });
}

test('dropping a loose block moves neither the palette nor the blocks', async ({ page }) => {
  await openWith(page);
  const before = [await boxOf(area(page)), await boxOf(blocks(page, 'loop'))];
  await drag(page, 'move', { x: 700, y: 200 });
  await expect(items(page)).toHaveCount(1);
  expect([await boxOf(area(page)), await boxOf(blocks(page, 'loop'))]).toEqual(before);
});

test('blocks that come loose from an “if” are put beside the list of problems', async ({
  page,
}) => {
  // Each node is an object of its own, with the next ID.
  let id = 1;
  const next = <Node extends object>(node: Node) => ({ ...node, id: (id += 1) });
  const branches = Array.from({ length: 4 }, () => ({
    condition: next(scan),
    body: [next(move), next(shoot)],
  }));
  const body = [{ type: 'if', id: 1, branches, else: null }];
  await store(page, { a: blockScript('Mine', { program: { astVersion: 1, body } }) });
  await open(page, '/workshop?script=a');
  await page.getByRole('button', { name: 'Remove this “else if”' }).last().click();
  await expect(items(page)).toHaveCount(2);
  const list = await boxOf(problems(page));
  for (const type of ['scan', 'move']) {
    const loose = workspace(page).locator(`.${type}.hasProblem`);
    const box = await boxOf(loose);
    expect(box.right <= list.x || box.bottom <= list.y, type).toBe(true);
    expect(box.x).toBeGreaterThan(223);
  }
  await undo(page).click();
  await expect(problems(page)).toHaveCount(0);
  await expect(asText(page)).toContainText('shoot');
});

/** The boxes of the list's buttons and of the part of the list that shows, before any scrolling. */
const listed = (page: Page) =>
  problems(page).evaluate((section) => {
    const list = section.querySelector('ul');
    if (!list) throw new Error('There is no list.');
    const { top, bottom } = list.getBoundingClientRect();
    const buttons = [...list.querySelectorAll('button')].map((button) => {
      const box = button.getBoundingClientRect();
      const middle = document.elementFromPoint((box.left + box.right) / 2, box.bottom - 2);
      return {
        name: button.textContent,
        isWhole: box.top >= top && box.bottom <= bottom,
        isCut: box.top < bottom && box.bottom > bottom,
        isInWindow: middle === button,
      };
    });
    return { buttons, scrolled: list.scrollTop };
  });

for (const [width, height] of [
  [1024, 768],
  [1280, 720],
  [1280, 800],
  [1440, 900],
  [390, 844],
] as const) {
  test(`at ${width}x${height}, a stray block beside an unfinished “if” shows its button at once`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const missing = { type: 'if', branches: [{ condition: null, body: [] }], else: null };
    const unfinished = { x: 36, y: 28, body: [loop(missing)] };
    const draft = (loose: object) =>
      blockScript('Mine', {
        program: { astVersion: 1, body: [] },
        draft: { version: 1, pieces: [unfinished, loose] },
      });
    await store(page, {
      scan: draft({ x: 330, y: 330, condition: scan }),
      move: draft({ x: 330, y: 330, body: [move] }),
    });
    for (const id of ['scan', 'move']) {
      await open(page, `/workshop?script=${id}`);
      await expect(items(page)).toHaveCount(2);
      const check = async () => {
        const { buttons, scrolled } = await listed(page);
        expect(scrolled).toBe(0);
        expect(buttons.map(({ name }) => name)).toEqual([
          'Show block',
          'Show block',
          'Delete block',
        ]);
        for (const { isWhole, isInWindow } of buttons) {
          expect(isWhole).toBe(true);
          // On a phone the list is below the blocks, so the page has to be scrolled to it.
          if (width >= 800) expect(isInWindow).toBe(true);
        }
        await expect(problems(page)).not.toContainText('more below');
      };
      await check();
      await page.getByRole('button', { name: 'What the blocks do' }).click();
      await expect(page.getByRole('region', { name: 'What the blocks do' })).toBeVisible();
      await check();
    }
  });
}

test('a list that is too long ends after a whole problem, and says how many are below', async ({
  page,
}) => {
  const many = Array.from({ length: 12 }, (_, index) => ({
    x: 36,
    y: 400 + index * 80,
    condition: scan,
  }));
  const list = problems(page).getByRole('list');
  await openWith(page, ...many);
  const expectWholeRows = async () => {
    const { buttons, scrolled } = await listed(page);
    expect(scrolled).toBe(0);
    expect(buttons.filter(({ isCut }) => isCut)).toEqual([]);
    const shown = buttons.filter(({ isWhole }) => isWhole).length / 2;
    expect(shown).toBeGreaterThanOrEqual(1);
    const rest = problems(page).getByText(`${buttons.length / 2 - shown} more below`);
    await expect(rest).toBeInViewport({ ratio: 1 });
    return shown;
  };
  const shown: number[] = [];
  for (const height of [720, 800, 1250, 768]) {
    await page.setViewportSize({ width: 1280, height });
    await drawnAll(page);
    shown.push(await expectWholeRows());
  }
  // A higher window has room for more of them.
  expect(shown).toEqual([2, 2, 3, 2]);
  await deletes(page).first().click();
  await expect(items(page)).toHaveCount(11);
  await expectWholeRows();

  // The ring around the last button is whole too.
  const before = await boxOf(problems(page));
  await shows(page).last().focus();
  await page.keyboard.press('Tab');
  await expect(deletes(page).last()).toBeFocused();
  await expect(problems(page)).toContainText('No more below');
  const ring = await deletes(page)
    .last()
    .evaluate((button) => {
      const { outlineWidth, outlineOffset } = getComputedStyle(button);
      return parseFloat(outlineWidth) + parseFloat(outlineOffset);
    });
  expect(ring).toBe(6);
  const [button, box] = [await boxOf(deletes(page).last()), await boxOf(list)];
  expect(button.bottom + ring).toBeLessThanOrEqual(box.bottom);
  expect(await boxOf(problems(page))).toEqual(before);
});
