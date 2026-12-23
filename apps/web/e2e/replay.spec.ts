// The replay player on a page of its own, until #33 gives the game matches to show.
import { expect, test as base, type Page } from '@playwright/test';
import { matchFixtures } from '../../../packages/contracts/fixtures/index.ts';
import type { EventLog } from '../../../packages/contracts/src/index.ts';
import { at, testLog, testTrace } from '../src/replay/testMatch.ts';
import { boxOf, layoutProblems, textSmallerThan } from './page.ts';
import type { ReplayPage } from './replay/page.tsx';
import { bundle, openTestPage, type PageFiles } from './testPage.ts';

declare global {
  interface Window {
    replay: ReplayPage;
  }
}

const test = base.extend<{ replayPage: undefined }, { files: PageFiles }>({
  files: [
    // Playwright requires the first argument to be a destructuring pattern.
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      await use(await bundle('replay/page.tsx'));
    },
    { scope: 'worker' },
  ],
  replayPage: [
    async ({ page, files }, use) => {
      // Time stands still, except where a test moves it.
      await page.clock.install();
      await openTestPage(page, '/replay-test', files);
      await page.clock.pauseAt(Date.now() + 60_000);
      await use(undefined);
    },
    { auto: true },
  ],
});

type Shown = Parameters<ReplayPage['show']>[0];
const names = { A: 'Hunter', B: 'Sentry' };
const fight = matchFixtures['move-failures'];

const show = async (page: Page, shown: Partial<Shown> = {}) => {
  await page.evaluate(
    (props) => {
      window.replay.show(props);
    },
    { log: fight.log, cast: { names }, ...shown },
  );
};
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const timeline = (page: Page) => page.getByRole('slider', { name: 'Turn' });
const arena = (page: Page) => page.getByRole('img', { name: 'health' });
const part = (page: Page, name: string) => page.locator(`[data-part="${name}"]`);
const expectTurn = (page: Page, turn: number, last = fight.log.turns.length) =>
  expect(
    page.getByText(turn === 0 ? `Start of ${last} turns` : `Turn ${turn} of ${last}`),
  ).toBeVisible();
const goTo = (page: Page, turn: number) => timeline(page).fill(String(turn));

/** What is drawn at each of the turns, read from where the browser puts the shapes. */
function drawnAt(page: Page, turns: number[]) {
  return page.evaluate(async (all) => {
    const find = (selector: string) => {
      const found = document.querySelector<SVGGraphicsElement>(selector);
      if (!found) throw new Error(`Nothing matches ${selector}`);
      return found;
    };
    const slider = document.querySelector<HTMLInputElement>('input[type=range]');
    const value = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    const floor = find('[data-part=floor]').getBoundingClientRect();
    const toCell = ({ x, y }: { x: number; y: number }) => {
      const across = ((x - floor.x) / floor.width) * 12;
      const down = ((y - floor.y) / floor.height) * 12;
      // To the middle of a cell exactly, apart from rounding.
      const round = (place: number) => Math.round((place - 0.5) * 100) / 100 + 0;
      return { x: round(across), y: round(down) };
    };
    const results = [];
    for (const turn of all) {
      value?.set?.call(slider, String(turn));
      slider?.dispatchEvent(new Event('input', { bubbles: true }));
      await Promise.resolve();
      const tags = [...document.querySelectorAll('bdi')].map((name) => {
        const pips = [...(name.nextElementSibling?.children ?? [])];
        const colors = pips.map((pip) => getComputedStyle(pip).backgroundColor);
        const own = getComputedStyle(name).color;
        return colors.filter((color) => color === own).length;
      });
      const bots = ['A', 'B'].map((id, index) => {
        const bot = find(`[data-part=bot-${id}]`);
        const matrix = bot.getScreenCTM();
        if (!matrix) throw new Error('The bot is not drawn.');
        const front = bot.querySelector<SVGPathElement>('[data-part=front]')?.getPointAtLength(0);
        const middle = toCell(new DOMPoint(0, 0).matrixTransform(matrix));
        const tip = toCell(new DOMPoint(front?.x, front?.y).matrixTransform(matrix));
        const [dx, dy] = [Math.round((tip.x - middle.x) * 4), Math.round((tip.y - middle.y) * 4)];
        const facings: Record<string, string> = {
          '0,-1': 'north',
          '1,0': 'east',
          '0,1': 'south',
          '-1,0': 'west',
        };
        const facing = facings[`${dx},${dy}`];
        return { id, ...middle, facing, health: tags[index] };
      });
      const pickups = [...document.querySelectorAll('[data-part=pickup]')].map((gem) => {
        const { x, y, width, height } = gem.getBoundingClientRect();
        return toCell({ x: x + width / 2, y: y + height / 2 });
      });
      const picture = document.querySelector('[role=img]')?.outerHTML;
      results.push({ state: { bots, pickups }, picture });
    }
    return results;
  }, turns);
}

for (const [name, { log, traces }] of Object.entries(matchFixtures)) {
  test(`shows every logged state of ${name}, however it is reached`, async ({ page }) => {
    await show(page, { log, traces });
    const states = [log.initialState, ...log.turns.map(({ state }) => state)];
    const turns = states.map((_, turn) => turn);
    const forwards = await drawnAt(page, turns);
    expect(forwards.map(({ state }) => state)).toEqual(states);
    const backwards = (await drawnAt(page, turns.toReversed())).toReversed();
    expect(backwards).toEqual(forwards);
    // Jumps of every size, both ways.
    const mixed = turns.map((turn) => (turn * 7) % states.length);
    expect(await drawnAt(page, mixed)).toEqual(mixed.map((turn) => forwards[turn]));
  });
}

test('playing to a turn shows the same as jumping to it', async ({ page }) => {
  await show(page, { traces: fight.traces });
  const last = fight.log.turns.length;
  const jumped = await drawnAt(
    page,
    Array.from({ length: last + 1 }, (_, turn) => turn),
  );
  await page.locator('body').press('Home');
  await page.getByRole('combobox', { name: 'Speed' }).selectOption('4x');
  await timeline(page).focus();
  const picture = () => arena(page).evaluate(({ outerHTML }) => outerHTML);
  for (let turn = 1; turn <= last; turn += 1) {
    await page.keyboard.press('Space');
    // Partway through the turn, where most things are between two places.
    await page.clock.runFor(120);
    await expectTurn(page, turn);
    if (turn === 2) expect(await picture()).not.toBe(jumped[turn]?.picture);
    await page.keyboard.press('Space');
    await expect(button(page, 'Play')).toBeVisible();
    expect(await picture()).toBe(jumped[turn]?.picture);
  }
  await page.keyboard.press('Home');
  await page.keyboard.press('Space');
  await page.clock.runFor(200 * last + 500);
  await expect(button(page, 'Play')).toBeVisible();
  await expectTurn(page, last);
  expect(await picture()).toBe(jumped[last]?.picture);

  // At the end, it plays from the start again.
  await page.keyboard.press('Space');
  await page.clock.runFor(100);
  await expectTurn(page, 1);
  await expect(button(page, 'Pause')).toBeVisible();
});

test('the keys play, step and jump, and holding Space plays only once', async ({ page }) => {
  await show(page);
  const keys: [key: string, turn: number][] = [
    ['ArrowRight', 1],
    ['ArrowRight', 2],
    ['ArrowLeft', 1],
    ['End', 11],
    ['ArrowRight', 11],
    ['Home', 0],
    ['ArrowLeft', 0],
  ];
  for (const focusTimeline of [false, true]) {
    if (focusTimeline) await timeline(page).focus();
    for (const [key, turn] of keys) {
      await page.keyboard.press(key);
      await expectTurn(page, turn);
    }
  }
  // Without `up`, each further `down` is a repeat.
  for (let count = 0; count < 5; count += 1) await page.keyboard.down('ArrowRight');
  await page.keyboard.up('ArrowRight');
  await expectTurn(page, 5);
  for (let count = 0; count < 4; count += 1) await page.keyboard.down('Space');
  await page.keyboard.up('Space');
  await expect(button(page, 'Pause')).toBeVisible();
  await timeline(page).blur();
  // A shortcut of the browser or the system isn't one of these.
  await page.keyboard.press('Shift+Space');
  await page.keyboard.press('Alt+Home');
  await expect(button(page, 'Pause')).toBeVisible();
});

test('the keys do nothing while the player types or chooses', async ({ page }) => {
  await show(page);
  await goTo(page, 5);
  await page.evaluate(() => {
    const fields = document.createElement('div');
    fields.style.cssText = 'position: fixed; top: 0';
    fields.innerHTML =
      '<input value="ab"><textarea>ab</textarea><p contenteditable>ab</p><dialog open><button>Fine</button></dialog>';
    document.body.append(fields);
  });
  const fields = ['input:not([type])', 'textarea', '[contenteditable]', 'dialog button'];
  for (const selector of fields) {
    await page.locator(selector).focus();
    for (const key of ['Home', 'ArrowRight', 'Space', 'End', 'ArrowLeft']) {
      await page.keyboard.press(key);
    }
    await expectTurn(page, 5);
    await expect(button(page, 'Play')).toBeVisible();
  }
  await expect(page.locator('input:not([type])')).toHaveValue('a b');

  // The speed list keeps its own keys too.
  const speed = page.getByRole('combobox', { name: 'Speed' });
  await speed.focus();
  await page.keyboard.press('End');
  await expectTurn(page, 5);
  await expect(button(page, 'Play')).toBeVisible();
});

test('Space presses a button reached by keyboard, but plays after a click', async ({ page }) => {
  await show(page, { traces: fight.traces });
  await button(page, 'Step forward').focus();
  await page.keyboard.press('Space');
  await expectTurn(page, 1);
  await expect(button(page, 'Play')).toBeVisible();
  await expect(button(page, 'Step forward')).toBeFocused();

  for (const control of [button(page, 'Step forward'), page.getByLabel('Show sensors')]) {
    await control.click();
    await page.keyboard.press('Space');
    await expect(button(page, 'Pause')).toBeVisible();
    await page.keyboard.press('Space');
    await expect(button(page, 'Play')).toBeVisible();
  }
  await expect(page.getByLabel('Show sensors')).not.toBeChecked();

  // The last step leaves the focus where it is, so the keys still work.
  await goTo(page, 10);
  await button(page, 'Step forward').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expectTurn(page, 11);
  await page.keyboard.press('ArrowLeft');
  await expectTurn(page, 10);
});

test.describe('the speed list', () => {
  test.use({ hasTouch: true });
  const speed = (page: Page) => page.getByRole('combobox', { name: 'Speed' });
  const label = (page: Page) => page.getByText('Speed', { exact: true });
  const openLists = (page: Page) => page.locator('select:open');

  /** Closes the list as a choice or Escape does. Tests can't do either on every system. */
  async function close(page: Page) {
    await speed(page).evaluate((list) => {
      list.blur();
      list.focus();
    });
    await expect(openLists(page)).toHaveCount(0);
    await expect(speed(page)).toBeFocused();
  }

  const ways: [string, (page: Page) => Promise<void>][] = [
    ['a click on it', (page) => speed(page).click()],
    ['a click on its label', (page) => label(page).click()],
    ['a tap on it', (page) => speed(page).tap()],
    ['a tap on its label', (page) => label(page).tap()],
  ];
  for (const [way, open] of ways) {
    test(`gives the keys back once it closes, after ${way}`, async ({ page }) => {
      await show(page);
      for (const choice of ['2x', null]) {
        await open(page);
        await expect(openLists(page)).toHaveCount(1);
        // While it's open, the keys are its own.
        await page.keyboard.press('End');
        await expectTurn(page, 0);
        if (choice) await speed(page).selectOption(choice);
        await close(page);
        // Some systems take the option that End had moved to.
        const chosen = await speed(page).inputValue();

        await page.keyboard.press('End');
        await expectTurn(page, 11);
        await page.keyboard.press('ArrowLeft');
        await expectTurn(page, 10);
        await page.keyboard.press('Space');
        await expect(button(page, 'Pause')).toBeVisible();
        await page.keyboard.press('Home');
        await expectTurn(page, 0);
        await page.keyboard.press('ArrowRight');
        await expectTurn(page, 1);
        await page.keyboard.press('Home');
        // None of them reached the list too.
        await expect(speed(page)).toHaveValue(chosen);
        await expect(openLists(page)).toHaveCount(0);
      }
    });
  }

  test('keeps its keys when it’s reached with Tab, even after a click', async ({ page }) => {
    await show(page);
    await speed(page).click();
    await close(page);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(speed(page)).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('End');
    await expectTurn(page, 0);
    await page.keyboard.press('Space');
    await expect(openLists(page)).toHaveCount(1);
    await expect(button(page, 'Play')).toBeVisible();
  });

  test('is the only list that gives its keys back', async ({ page }) => {
    await show(page);
    await page.evaluate(() => {
      const list = document.createElement('select');
      list.style.cssText = 'position: fixed; top: 0';
      list.innerHTML = '<option>one<option>two';
      document.body.append(list);
    });
    const other = page.locator('body > select');
    await other.click();
    await other.click();
    await expect(openLists(page)).toHaveCount(0);
    await expect(other).toBeFocused();
    await page.keyboard.press('End');
    await expectTurn(page, 0);
  });
});

test('dragging the timeline while it plays pauses it where the player lets go', async ({
  page,
}) => {
  await show(page);
  await button(page, 'Play').click();
  await page.clock.runFor(1000);
  await expectTurn(page, 2);
  const { x, y, width, height } = await boxOf(timeline(page));
  const place = (turn: number) => x + 9 + (turn / 11) * (width - 18);
  await page.mouse.move(place(2), y + height / 2);
  await page.mouse.down();
  await expect(button(page, 'Play')).toBeVisible();
  await page.mouse.move(place(8), y + height / 2, { steps: 4 });
  await page.clock.runFor(3000);
  await expectTurn(page, 8);
  await page.mouse.up();
  await page.clock.runFor(3000);
  await expectTurn(page, 8);
});

test('the markers jump to the key moments', async ({ page }) => {
  await show(page, { cast: { names, you: 'A' } });
  const markers = page.getByRole('list', { name: 'Key moments' }).getByRole('button');
  await expect(markers).toHaveCount(5);
  await button(page, 'Turn 6: Sentry hit you').click();
  await expectTurn(page, 6);
  await expect(arena(page)).toHaveAccessibleName(
    /^You: column 6, row 7, facing east, health 1 of 3\. Sentry: column 7, row 7, facing west, health 3 of 3\./,
  );
  const [marker, slider] = [await boxOf(markers.nth(1)), await boxOf(timeline(page))];
  const thumb = slider.x + 9 + (6 / 11) * (slider.width - 18);
  expect(Math.abs(marker.x + marker.width / 2 - thumb)).toBeLessThan(1);
});

const energy = [
  { x: 6, y: 7 },
  { x: 2, y: 2 },
  { x: 10, y: 9 },
  { x: 9, y: 4 },
];
/** Turns that together have every effect, in several directions, with bot A's sensors. */
const everyEffect = {
  log: testLog({ A: at(3, 6, 'east'), B: at(6, 6, 'south'), pickups: energy }, [
    {
      events: [
        { type: 'shot', bot: 'A', x: 6, y: 6 },
        { type: 'hit', bot: 'B', health: 2 },
        { type: 'move', bot: 'B', x: 6, y: 7 },
        { type: 'pickup', bot: 'B', x: 6, y: 7, health: 3 },
      ],
      B: at(6, 7, 'south'),
      pickups: energy.slice(1),
    },
    { events: [{ type: 'move-failed', bot: 'B', reason: 'wall' }] },
    {
      events: [
        { type: 'turn', bot: 'A', facing: 'north' },
        { type: 'turn', bot: 'B', facing: 'west' },
      ],
      A: at(3, 6, 'north'),
      B: at(6, 7, 'west'),
    },
    {
      events: [
        { type: 'shot', bot: 'A', x: 3, y: 3 },
        { type: 'move-failed', bot: 'B', reason: 'wall' },
      ],
      // Puts bot B below bot A for the next turn, which no real match would do.
      B: at(3, 9, 'north'),
    },
    {
      events: [
        { type: 'shot', bot: 'B', x: 3, y: 6 },
        { type: 'hit', bot: 'A', health: 2 },
      ],
      A: at(3, 6, 'north', 2),
    },
  ]),
  traces: {
    A: testTrace('A', [
      [
        { node: 1, sensor: 'radar', result: 'ahead' },
        { node: 2, sensor: 'scan', result: 'enemy', x: 6, y: 6 },
      ],
      [{ node: 1, sensor: 'radar', result: 'right' }],
      [],
      [
        { node: 1, sensor: 'radar', result: 'left' },
        { node: 2, sensor: 'scan', result: 'empty', x: 3, y: 4 },
      ],
      [],
    ]),
  },
};
const EFFECTS = { 1: ['shot', 'hit', 'energy', 'scan', 'radar'], 2: ['move-failed'] };

/**
 * An effect's box, the ends of its first line and that line's color. Places are in cells from the
 * arena's corner, so the cell (3, 6) runs from 3 to 4 and from 6 to 7.
 */
const drawnEffect = (page: Page, name: string) =>
  part(page, name).evaluate((element) => {
    const floor = document.querySelector('[data-part=floor]')?.getBoundingClientRect();
    if (!floor) throw new Error('There is no arena.');
    const shapes = [element, ...element.querySelectorAll('*')].filter(
      (shape) => shape instanceof SVGGeometryElement,
    );
    const lines = shapes.map((shape) => {
      const matrix = shape.getScreenCTM();
      if (!matrix) throw new Error('The effect is not drawn.');
      return Array.from({ length: 41 }, (_, index) => {
        const place = shape.getPointAtLength((shape.getTotalLength() * index) / 40);
        const { x, y } = new DOMPoint(place.x, place.y).matrixTransform(matrix);
        return [((x - floor.x) / floor.width) * 12, ((y - floor.y) / floor.height) * 12] as const;
      });
    });
    const xs = lines.flat().map(([x]) => x);
    const ys = lines.flat().map(([, y]) => y);
    const [first] = shapes;
    return {
      box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
      ends: [lines[0]?.[0], lines[0]?.at(-1)].flatMap((end) => [...(end ?? [])]),
      color: first && getComputedStyle(first).stroke,
    };
  });

/** Compares places to within an eighth of a cell, which leaves the exact sizes to the design. */
function expectNear(found: readonly number[], expected: readonly number[], what: string) {
  const isNear =
    found.length === expected.length &&
    found.every((value, index) => Math.abs(value - (expected[index] ?? NaN)) < 0.125);
  const places = found.map((value) => value.toFixed(2)).join(', ');
  expect(isNear, `${what}: ${places} instead of ${expected.join(', ')}`).toBe(true);
}

test('each effect is where it happened, in the color of who did it', async ({ page }) => {
  await show(page, everyEffect);
  const colorOf = (bot: string) =>
    part(page, `bot-${bot}`)
      .locator('path, rect')
      .first()
      .evaluate((shape) => getComputedStyle(shape).fill);
  const [colorA, colorB] = [await colorOf('A'), await colorOf('B')];
  expect(colorA).not.toBe(colorB);
  /** Left, top, right and bottom. */
  const boxes: [turn: number, effect: string, box: number[]][] = [
    // Around bot B, where it is after its move.
    [1, 'hit', [5.8, 6.8, 7.2, 8.2]],
    // Beside bot B, on the energy's cell.
    [1, 'energy', [6.8, 7, 7.3, 7.9]],
    // The two cells between the bots.
    [1, 'scan', [4.1, 6.1, 5.9, 6.9]],
    // East of bot A, then south, then west.
    [1, 'radar', [4, 5.75, 4.8, 7.25]],
    [2, 'radar', [2.75, 7, 4.25, 7.8]],
    [4, 'radar', [2.2, 5.75, 3, 7.25]],
    // The south edge of bot B's cell, then the west edge of the cell it's in after the turn.
    [2, 'move-failed', [6, 7.95, 7, 7.95]],
    [4, 'move-failed', [3.05, 9, 3.05, 10]],
    // Two cells to the north of bot A.
    [4, 'scan', [3.1, 4.1, 3.9, 5.9]],
    [5, 'hit', [2.8, 5.8, 4.2, 7.2]],
  ];
  for (const [turn, effect, box] of boxes) {
    await goTo(page, turn);
    expectNear((await drawnEffect(page, effect)).box, box, `${effect} on turn ${turn}`);
  }

  /** From the shooter's edge to the bot it hit, or to the far side of the last cell. */
  const shots: [turn: number, ends: number[], color: string][] = [
    [1, [3.85, 6.5, 6.15, 6.5], colorA],
    [4, [3.5, 6.15, 3.5, 3], colorA],
    [5, [3.5, 9.15, 3.5, 6.85], colorB],
  ];
  for (const [turn, ends, color] of shots) {
    await goTo(page, turn);
    const shot = await drawnEffect(page, 'shot');
    expectNear(shot.ends, ends, `shot on turn ${turn}`);
    expect(shot.color, `color of the shot on turn ${turn}`).toBe(color);
    // Turn 4's shot hits nothing.
    if (turn === 4) await expect(part(page, 'hit')).toHaveCount(0);
    else {
      expect((await drawnEffect(page, 'hit')).color, `color of the hit on turn ${turn}`).toBe(
        color,
      );
    }
  }
});

test('each effect has a shape of its own', async ({ page }) => {
  await show(page, everyEffect);
  const shapes: string[] = [];
  for (const [turn, effects] of Object.entries(EFFECTS)) {
    await goTo(page, Number(turn));
    for (const effect of effects) {
      const { width, height } = await boxOf(part(page, effect));
      expect(Math.max(width, height)).toBeGreaterThan(20);
      // The shapes without their place, size or color: how many of which kind, and their outline.
      shapes.push(
        await part(page, effect).evaluate((element) =>
          [element, ...element.querySelectorAll('*')]
            .map(({ tagName, attributes }) => {
              const commands = attributes.getNamedItem('d')?.value.replace(/[^a-z]/gi, '') ?? '';
              return `${tagName}${commands}`;
            })
            .join(' '),
        ),
      );
    }
  }
  expect(shapes).toHaveLength(6);
  expect(new Set(shapes).size).toBe(6);
  // The bots too: a triangle and a block.
  await expect(part(page, 'bot-A').locator('rect')).toHaveCount(0);
  await expect(part(page, 'bot-B').locator('rect')).toHaveCount(1);
});

test('the viewer’s own bot is the yellow triangle, on either side', async ({ page }) => {
  await show(page, { cast: { names, you: 'B' } });
  await expect(part(page, 'bot-B').locator('rect')).toHaveCount(0);
  await expect(part(page, 'bot-A').locator('rect')).toHaveCount(1);
  await expect(page.locator('bdi')).toHaveText(['Hunter', 'You']);
});

test('sensors are drawn only from a trace, and the switch hides them', async ({ page }) => {
  const sensors = page.locator('[data-part=scan], [data-part=radar]');
  await show(page, everyEffect);
  await goTo(page, 1);
  await expect(sensors).toHaveCount(2);
  await page.getByLabel('Show sensors').uncheck();
  await expect(sensors).toHaveCount(0);
  await expect(part(page, 'shot')).toHaveCount(1);

  // Without a trace there is nothing to switch, and nothing says so.
  await show(page, { log: everyEffect.log });
  await goTo(page, 1);
  await expect(part(page, 'shot')).toHaveCount(1);
  await expect(sensors).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText(/sensor/i);
  await expect(page.getByRole('alert')).toHaveCount(0);

  // The match can be watched without a trace that isn't its own.
  await show(page, { log: everyEffect.log, traces: { A: fight.traces.A } });
  await expect(page.getByRole('alert')).toHaveText(/sensor readings don’t fit this match/);
  await goTo(page, 1);
  await expect(part(page, 'shot')).toHaveCount(1);
  await expect(sensors).toHaveCount(0);
});

test('a log that can’t be shown gives a message and no player', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', ({ message }) => errors.push(message));
  const { log } = fight;
  const bad: [unknown, RegExp][] = [
    [{ ...log, turns: log.turns.slice(0, 4) }, /damaged or incomplete/],
    [{ ...log, logVersion: 2 }, /Reload the page to get the latest version/],
    [null, /damaged or incomplete/],
  ];
  for (const [value, message] of bad) {
    await show(page, { log: value });
    await expect(page.getByRole('alert')).toHaveText(message);
    await expect(page.getByRole('region', { name: 'Replay' })).toHaveCount(0);
  }
  await page.keyboard.press('Space');
  await page.keyboard.press('End');
  expect(errors).toEqual([]);
});

test('names are shown as text', async ({ page }) => {
  const name = '<img src=x onerror="document.title=1"><b>é</b>';
  await show(page, { cast: { names: { A: name, B: '&lt;b&gt;' } } });
  await expect(page.locator('bdi')).toHaveText([name, '&lt;b&gt;']);
  await expect(page.locator('main img, main b')).toHaveCount(0);
  await expect(page).toHaveTitle('Test');
});

test('with reduced motion, bots jump from cell to cell', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await show(page, { traces: fight.traces });
  const jumped = await drawnAt(page, [1, 2, 3, 0]);
  await button(page, 'Play').click();
  for (const turn of [1, 2, 3]) {
    await page.clock.runFor(turn === 1 ? 300 : 800);
    await expectTurn(page, turn);
    const picture = await arena(page).evaluate(({ outerHTML }) => outerHTML);
    expect(picture).toBe(jumped[turn - 1]?.picture);
  }
  await expect(button(page, 'Pause')).toBeVisible();
});

test('closing a replay while it plays leaves nothing running', async ({ page }) => {
  await page.evaluate(() => {
    const running = new Set<unknown>();
    Object.assign(window, { running });
    const request = window.requestAnimationFrame.bind(window);
    const cancel = window.cancelAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) => {
      const id = request((time) => {
        running.delete(id);
        callback(time);
      });
      running.add(id);
      return id;
    };
    window.cancelAnimationFrame = (id) => {
      running.delete(id);
      cancel(id);
    };
    const matchMedia = window.matchMedia.bind(window);
    const lists = new Map<string, MediaQueryList>();
    window.matchMedia = (query) => {
      const list = lists.get(query) ?? watch(matchMedia(query));
      lists.set(query, list);
      return list;
    };
    function watch<T extends EventTarget>(target: T): T {
      const add = target.addEventListener.bind(target);
      const remove = target.removeEventListener.bind(target);
      target.addEventListener = (type: string, listener: EventListener) => {
        // React listens to the page's selection for as long as the page is open.
        if (type !== 'selectionchange') running.add(listener);
        add(type, listener);
      };
      target.removeEventListener = (type: string, listener: EventListener) => {
        running.delete(listener);
        remove(type, listener);
      };
      return target;
    }
    watch<EventTarget>(window);
    watch<EventTarget>(document);
  });
  const running = () =>
    page.evaluate(() => (window as unknown as { running: Set<unknown> }).running.size);
  await show(page);
  await button(page, 'Play').click();
  await page.clock.runFor(1000);
  await expectTurn(page, 2);
  // A frame, and listeners for the keys, the pointer, the tab and the motion setting.
  expect(await running()).toBe(5);
  await button(page, 'Pause').click();
  await expect.poll(running).toBe(3);
  await button(page, 'Play').click();
  await expect.poll(running).toBe(5);
  await page.evaluate(() => {
    window.replay.close();
  });
  await expect.poll(running).toBe(0);
});

const longNames = { A: 'W'.repeat(40), B: 'A bot whose name is as long as allowed..' };
/** Bots side by side in a corner who hit each other, one that then takes energy, and a wall. */
const corner: EventLog = testLog(
  {
    A: at(10, 11, 'east'),
    B: at(11, 11, 'west'),
    pickups: [
      { x: 10, y: 10 },
      { x: 9, y: 11 },
      { x: 11, y: 10 },
      { x: 0, y: 1 },
    ],
  },
  [
    {
      events: [
        { type: 'shot', bot: 'A', x: 11, y: 11 },
        { type: 'shot', bot: 'B', x: 10, y: 11 },
        { type: 'hit', bot: 'A', health: 2 },
        { type: 'hit', bot: 'B', health: 2 },
      ],
      A: at(10, 11, 'east', 2),
      B: at(11, 11, 'west', 2),
    },
    {
      events: [
        { type: 'move-failed', bot: 'A', reason: 'wall' },
        { type: 'move-failed', bot: 'B', reason: 'wall' },
      ],
      A: at(0, 0, 'west', 2),
      B: at(1, 0, 'north', 2),
    },
  ],
);

for (const [width, height] of [
  [1440, 950],
  [1280, 720],
  [800, 1000],
  [360, 740],
] as const) {
  test(`everything fits and can be read at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const cast = { names: longNames };
    const traces = { A: testTrace('A', [[], []]) };
    await show(page, { log: corner, traces, cast });
    for (const turn of [0, 1, 2]) {
      await goTo(page, turn);
      expect(await layoutProblems(page)).toEqual([]);
      expect(await textSmallerThan(page, 15)).toEqual([]);
      const [a, b] = [
        await boxOf(page.locator('bdi').nth(0)),
        await boxOf(page.locator('bdi').nth(1)),
      ];
      expect(Math.max(a.y, b.y)).toBeGreaterThan(Math.min(a.bottom, b.bottom));
    }
    const floor = await boxOf(part(page, 'floor'));
    expect(floor.width).toBeGreaterThan(300);
    // On a computer, the arena and the controls are on the screen together.
    if (width > height) {
      expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(height);
    }
  });
}

test('energy next to a bot stays in view beside its name', async ({ page }) => {
  await show(page, { log: corner });
  const name = await boxOf(page.locator('bdi').first());
  const gem = await boxOf(part(page, 'pickup').first());
  expect(name.bottom).toBeLessThanOrEqual(gem.y);
});

test('a match of one turn plays, ends and starts again', async ({ page }) => {
  const log = testLog({ A: at(5, 6, 'east'), B: at(6, 6, 'west') }, [
    { events: [{ type: 'turn', bot: 'A', facing: 'south' }], A: at(5, 6, 'south') },
  ]);
  await show(page, { log });
  await expect(page.getByText('Start of 1 turn', { exact: true })).toBeVisible();
  for (let round = 0; round < 2; round += 1) {
    await button(page, 'Play').click();
    await expect(button(page, 'Pause')).toBeVisible();
    await page.clock.runFor(1000);
    await expect(button(page, 'Play')).toBeVisible();
    await expectTurn(page, 1, 1);
  }
});
