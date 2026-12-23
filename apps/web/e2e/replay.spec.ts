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

/** Turns that together have every effect, with bot A's sensors. */
const everyEffect = {
  log: testLog(
    {
      A: at(3, 6, 'east'),
      B: at(6, 6, 'south'),
      pickups: [
        { x: 6, y: 7 },
        { x: 2, y: 2 },
        { x: 10, y: 9 },
        { x: 9, y: 4 },
      ],
    },
    [
      {
        events: [
          { type: 'shot', bot: 'A', x: 6, y: 6 },
          { type: 'hit', bot: 'B', health: 2 },
          { type: 'move', bot: 'B', x: 6, y: 7 },
          { type: 'pickup', bot: 'B', x: 6, y: 7, health: 3 },
        ],
        B: at(6, 7, 'south'),
        pickups: [
          { x: 2, y: 2 },
          { x: 10, y: 9 },
          { x: 9, y: 4 },
        ],
      },
      { events: [{ type: 'move-failed', bot: 'B', reason: 'wall' }] },
    ],
  ),
  traces: {
    A: testTrace('A', [
      [
        { node: 1, sensor: 'radar', result: 'ahead' },
        { node: 2, sensor: 'scan', result: 'enemy', x: 6, y: 6 },
      ],
      [{ node: 1, sensor: 'radar', result: 'right' }],
    ]),
  },
};
const EFFECTS = { 1: ['shot', 'hit', 'energy', 'scan', 'radar'], 2: ['move-failed'] };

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
  // A frame, and listeners for the keys, the tab and the motion setting.
  expect(await running()).toBe(4);
  await button(page, 'Pause').click();
  await expect.poll(running).toBe(2);
  await button(page, 'Play').click();
  await expect.poll(running).toBe(4);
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
      // The names lie over the arena on purpose.
      const problems = await layoutProblems(page);
      expect(problems.filter((problem) => !problem.includes('<svg>'))).toEqual([]);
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
