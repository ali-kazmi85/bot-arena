// The 3D arena in the replay player. What it shows is read from the scene that three.js draws.
import { expect, type Page } from '@playwright/test';
import { matchFixtures } from '../../../packages/contracts/fixtures/index.ts';
import { at, testLog, testTrace } from '../src/replay/testMatch.ts';
import { boxOf, colorsAt, distance, layoutProblems, textSmallerThan } from './page.ts';
import {
  arena,
  arenaNames,
  button,
  expectTurn,
  fight,
  goTo,
  names,
  part,
  show,
  test,
} from './replayPage.ts';

const switchTo = (page: Page, view: '3D arena' | '2D grid') => button(page, view);
const canvas = (page: Page) => arena(page).locator('canvas');
const grid = (page: Page) => part(page, 'floor');
const problem = (page: Page) => page.getByRole('alert');
const speed = (page: Page) => page.getByRole('combobox', { name: 'Speed' });
const read = (page: Page) => page.evaluate(() => window.replay.arena.read());

async function expect3D(page: Page) {
  await expect(canvas(page)).toHaveCount(1);
  await expect(grid(page)).toHaveCount(0);
  await expect(switchTo(page, '3D arena')).toHaveAttribute('aria-pressed', 'true');
  await expect(switchTo(page, '2D grid')).toHaveAttribute('aria-pressed', 'false');
}
async function expect2D(page: Page) {
  await expect(grid(page)).toHaveCount(1);
  await expect(page.locator('canvas')).toHaveCount(0);
  await expect(switchTo(page, '3D arena')).toHaveAttribute('aria-pressed', 'false');
  await expect(switchTo(page, '2D grid')).toHaveAttribute('aria-pressed', 'true');
}
async function open3D(page: Page, shown: Parameters<typeof show>[1] = {}) {
  await show(page, shown);
  await switchTo(page, '3D arena').click();
  await expect3D(page);
}

/** The state that was drawn at each of the turns, one after the other. */
const drawnAt = (page: Page, turns: number[]) =>
  page.evaluate(async (all) => {
    const slider = document.querySelector<HTMLInputElement>('input[type=range]');
    const value = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    const states = [];
    for (const turn of all) {
      value?.set?.call(slider, String(turn));
      slider?.dispatchEvent(new Event('input', { bubbles: true }));
      await Promise.resolve();
      states.push(window.replay.arena.read().drawn?.state);
    }
    return states;
  }, turns);

for (const [name, { log }] of Object.entries(matchFixtures)) {
  test(`draws every logged state of ${name}`, async ({ page }) => {
    // Drawing is slow without a graphics card, and the size makes no difference here.
    await page.setViewportSize({ width: 400, height: 500 });
    await open3D(page, { log });
    const states = [log.initialState, ...log.turns.map(({ state }) => state)];
    const turns = states.map((_, turn) => turn);
    expect(await drawnAt(page, turns)).toEqual(states);
    if (states.length > 50) return;
    const mixed = turns.map((turn) => (turn * 7) % states.length);
    expect(await drawnAt(page, mixed)).toEqual(mixed.map((turn) => states[turn]));
  });
}

test('what is drawn has the design’s colors, in the right places', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 950 });
  await open3D(page, {
    log: testLog({ A: at(1, 1, 'east'), B: at(8, 3, 'south') }, [
      { events: [{ type: 'idle', bot: 'A', reason: 'script-ended' }] },
    ]),
    cast: { names, you: 'A' },
  });
  await page.evaluate(() => document.fonts.ready);
  const { drawn } = await read(page);
  const box = await boxOf(canvas(page));
  const [a, b] = (drawn?.bots ?? []).map(({ screen: { x, y } }) => ({
    x: box.x + ((x + 1) / 2) * box.width,
    y: box.y + ((1 - y) / 2) * box.height,
  }));
  if (!a || !b) throw new Error('The bots weren’t drawn.');
  // The bots are 7 cells apart to the east and 2 to the south.
  const cell = (b.x - a.x) / (5 * Math.SQRT1_2);
  const colors = await colorsAt(page, [
    // On the triangle behind its arrow, on both sides of the block, and on the floor in front.
    [a.x - 0.18 * cell, a.y - 0.6 * cell],
    [b.x - 0.24 * cell, b.y - 0.16 * cell],
    [b.x + 0.24 * cell, b.y - 0.16 * cell],
    [a.x, a.y + 0.88 * cell],
  ]);
  const tokens = await page.evaluate(() =>
    ['you', 'opponent-left', 'opponent-right', 'arena-floor'].map((name) => {
      const probe = document.createElement('i');
      probe.style.color = `var(--color-${name})`;
      document.body.append(probe);
      const { color } = getComputedStyle(probe);
      probe.remove();
      return color;
    }),
  );
  colors.forEach((color, index) => {
    expect(distance(color, tokens[index] ?? ''), `${color} for ${tokens[index]}`).toBeLessThan(4);
  });
});

/** Loses the graphics as a browser does, for example when the graphics card is reset. */
const loseGraphics = (page: Page) =>
  canvas(page).evaluate((element: HTMLCanvasElement) => {
    element.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
  });

const setHidden = (page: Page, hidden: boolean) =>
  page.evaluate((value) => {
    Object.defineProperty(document, 'hidden', { configurable: true, value });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);

test.describe('the switch', () => {
  test.use({ hasTouch: true });

  const ways: [string, (page: Page, view: '3D arena' | '2D grid') => Promise<void>][] = [
    ['a click', (page, view) => switchTo(page, view).click()],
    ['a tap', (page, view) => switchTo(page, view).tap()],
    [
      'Enter',
      async (page, view) => {
        await switchTo(page, view).focus();
        await page.keyboard.press('Enter');
      },
    ],
    [
      'Space',
      async (page, view) => {
        await switchTo(page, view).focus();
        await page.keyboard.press('Space');
      },
    ],
  ];
  for (const [way, choose] of ways) {
    test(`keeps the turn, the speed and the play state, and leaves the keys alone, after ${way}`, async ({
      page,
    }) => {
      await show(page);
      await expect2D(page);
      await speed(page).selectOption('2x');
      const last = fight.log.turns.length;
      for (const turn of [0, 4, last]) {
        await goTo(page, turn);
        for (const view of ['3D arena', '2D grid'] as const) {
          await choose(page, view);
          await (view === '3D arena' ? expect3D(page) : expect2D(page));
          await expectTurn(page, turn);
          await expect(speed(page)).toHaveValue('2');
          await expect(button(page, 'Play')).toBeVisible();
        }
      }

      for (const view of ['3D arena', '2D grid'] as const) {
        await page.keyboard.press('Home');
        await expectTurn(page, 0);
        await page.keyboard.press('ArrowRight');
        await expectTurn(page, 1);
        await page.keyboard.press('Space');
        await expect(button(page, 'Pause')).toBeVisible();
        // Two turns at 2x, and part of the next.
        await page.clock.runFor(900);
        await expectTurn(page, 4);
        await choose(page, view);
        await (view === '3D arena' ? expect3D(page) : expect2D(page));
        await expectTurn(page, 4);
        await expect(button(page, 'Pause')).toBeVisible();
        await expect(speed(page)).toHaveValue('2');
        // It plays on, and the keys still work without a click anywhere else.
        await page.clock.runFor(400);
        await expectTurn(page, 5);
        await page.keyboard.press('Space');
        await expect(button(page, 'Play')).toBeVisible();
        await (view === '3D arena' ? expect3D(page) : expect2D(page));
        await page.keyboard.press('End');
        await expectTurn(page, last);
        await page.keyboard.press('ArrowLeft');
        await expectTurn(page, last - 1);
      }
    });
  }
});

test('while it plays, bots jump when the 2D grid’s arrive, and it isn’t drawn in between', async ({
  page,
}) => {
  // Bot A is hit by bot B, moves, and takes energy.
  const energy = [
    { x: 5, y: 7 },
    { x: 0, y: 0 },
    { x: 11, y: 11 },
    { x: 0, y: 11 },
  ];
  const log = testLog({ A: at(5, 6, 'south', 3), B: at(5, 2, 'south'), pickups: energy }, [
    {
      events: [
        { type: 'shot', bot: 'B', x: 5, y: 6 },
        { type: 'hit', bot: 'A', health: 2 },
        { type: 'turn', bot: 'A', facing: 'west' },
      ],
      A: at(5, 6, 'west', 2),
    },
    { events: [{ type: 'idle', bot: 'A', reason: 'script-ended' }] },
  ]);
  await open3D(page, { log });
  await button(page, 'Play').click();
  const botA = async () => (await read(page)).drawn?.state.bots[0];
  await page.clock.runFor(150);
  expect(await botA()).toMatchObject({ facing: 'south', health: 3 });
  await page.clock.runFor(250);
  expect(await botA()).toMatchObject({ facing: 'south', health: 2 });
  await page.clock.runFor(250);
  expect(await botA()).toMatchObject({ facing: 'west', health: 2 });
  const { draws } = await read(page);
  await page.clock.runFor(100);
  expect((await read(page)).draws).toBe(draws);

  // With reduced motion, a turn is there at once.
  await page.keyboard.press('Home');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.keyboard.press('Space');
  await page.clock.runFor(20);
  await expectTurn(page, 1, 2);
  expect(await botA()).toMatchObject({ facing: 'west', health: 2 });
});

test.describe('without graphics', () => {
  const failures: [string, (page: Page) => Promise<void>][] = [
    [
      'the browser has no WebGL',
      (page) =>
        page.evaluate(() => {
          HTMLCanvasElement.prototype.getContext = () => null;
        }),
    ],
    [
      'the browser throws',
      (page) =>
        page.evaluate(() => {
          HTMLCanvasElement.prototype.getContext = () => {
            throw new Error('Not today');
          };
        }),
    ],
    [
      'the graphics are lost at once',
      (page) =>
        page.evaluate(() => {
          const real = Reflect.get(HTMLCanvasElement.prototype, 'getContext') as (
            this: HTMLCanvasElement,
            type: string,
          ) => WebGL2RenderingContext | null;
          Object.assign(HTMLCanvasElement.prototype, {
            getContext(this: HTMLCanvasElement, type: string) {
              const context = real.call(this, type);
              context?.getExtension('WEBGL_lose_context')?.loseContext();
              return context;
            },
          });
        }),
    ],
    [
      'three.js can’t use what it gets',
      (page) =>
        page.evaluate(() => {
          WebGL2RenderingContext.prototype.getParameter = () => {
            throw new Error('Broken driver');
          };
        }),
    ],
  ];
  for (const [when, sabotage] of failures) {
    test(`the 2D grid stays, with an explanation, if ${when}`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', ({ message }) => errors.push(message));
      await sabotage(page);
      await show(page);
      await speed(page).selectOption('4x');
      await button(page, 'Play').click();
      await page.clock.runFor(500);
      await expectTurn(page, 3);
      for (let time = 0; time < 2; time += 1) {
        await switchTo(page, '3D arena').click();
        await expect(problem(page)).toHaveText(
          'This browser can’t show 3D graphics right now, so this is the 2D grid.',
        );
        await expect2D(page);
        await expectTurn(page, 3);
        await expect(button(page, 'Pause')).toBeVisible();
        await expect(speed(page)).toHaveValue('4');
      }
      await page.clock.runFor(200);
      await expectTurn(page, 4);
      await switchTo(page, '2D grid').click();
      await expect(problem(page)).toHaveCount(0);
      const held = await page.evaluate(() => window.replay.arena.held());
      expect(held.filter(({ hasContext }) => hasContext)).toEqual([]);
      expect(errors).toEqual([]);
    });
  }

  const moments: [string, (page: Page) => Promise<void>, turn: number, isPlaying: boolean][] = [
    ['on the first turn', (page) => goTo(page, 0), 0, false],
    ['while paused', (page) => goTo(page, 5), 5, false],
    ['on the last turn', (page) => goTo(page, 11), 11, false],
    [
      'while it plays',
      async (page) => {
        await button(page, 'Play').click();
        await page.clock.runFor(1000);
      },
      3,
      true,
    ],
    [
      'in a hidden tab',
      async (page) => {
        await button(page, 'Play').click();
        await page.clock.runFor(1000);
        await setHidden(page, true);
        await page.clock.runFor(5000);
      },
      3,
      true,
    ],
  ];
  for (const [when, arrive, turn, isPlaying] of moments) {
    test(`the 2D grid takes over if they are lost ${when}, and again after going back`, async ({
      page,
    }) => {
      const errors: string[] = [];
      page.on('pageerror', ({ message }) => errors.push(message));
      await open3D(page);
      await speed(page).selectOption('2x');
      await arrive(page);
      for (let time = 0; time < 2; time += 1) {
        await expect3D(page);
        await loseGraphics(page);
        await expect(problem(page)).toHaveText(
          'The browser stopped the 3D graphics, so this is the 2D grid. You can switch back to 3D.',
        );
        await expect2D(page);
        await expectTurn(page, turn);
        await expect(speed(page)).toHaveValue('2');
        await expect(button(page, isPlaying ? 'Pause' : 'Play')).toBeVisible();
        await switchTo(page, '3D arena').click();
        await expect(problem(page)).toHaveCount(0);
      }
      await expect3D(page);
      expect((await read(page)).drawn?.state).toEqual(
        turn === 0 ? fight.log.initialState : expect.anything(),
      );
      await setHidden(page, false);
      if (isPlaying) {
        await page.clock.runFor(420);
        await expectTurn(page, turn + 1);
      }
      expect(errors).toEqual([]);
    });
  }
});

type AddListener = (this: EventTarget, ...args: [type: string, listener: unknown]) => void;

test('opening 20 replays and switching 20 times leaves nothing behind', async ({ page }) => {
  // Without a graphics card, each of the 31 arenas takes a while to start.
  test.slow();
  await page.setViewportSize({ width: 800, height: 700 });
  const warnings: string[] = [];
  page.on('console', (message) => warnings.push(message.text()));
  await page.evaluate(() => {
    const running = new Map<string, number>();
    const count = (what: string, change: number) =>
      running.set(what, (running.get(what) ?? 0) + change);
    Object.assign(window, { running });
    const prototype = EventTarget.prototype;
    const add = Reflect.get(prototype, 'addEventListener') as AddListener;
    const remove = Reflect.get(prototype, 'removeEventListener') as AddListener;
    const listening = new WeakMap<EventTarget, Map<unknown, Set<string>>>();
    const typesOf = (target: EventTarget, listener: unknown) => {
      const listeners = listening.get(target) ?? new Map<unknown, Set<string>>();
      const types = listeners.get(listener) ?? new Set<string>();
      listening.set(target, listeners.set(listener, types));
      return types;
    };
    const nameOf = (target: EventTarget | undefined, type: string) =>
      `${type} on ${(target ?? window).constructor.name}`;
    prototype.addEventListener = function (
      this: EventTarget | undefined,
      ...args: Parameters<AddListener>
    ) {
      const types = typesOf(this ?? window, args[1]);
      if (!types.has(args[0])) count(nameOf(this, args[0]), 1);
      types.add(args[0]);
      add.apply(this ?? window, args);
    };
    prototype.removeEventListener = function (
      this: EventTarget | undefined,
      ...args: Parameters<AddListener>
    ) {
      if (typesOf(this ?? window, args[1]).delete(args[0])) count(nameOf(this, args[0]), -1);
      remove.apply(this ?? window, args);
    };
    const Observer = window.ResizeObserver;
    window.ResizeObserver = class extends Observer {
      constructor(callback: ResizeObserverCallback) {
        super(callback);
        count('ResizeObserver', 1);
      }
      override disconnect() {
        super.disconnect();
        count('ResizeObserver', -1);
      }
    };
    const request = window.requestAnimationFrame.bind(window);
    const cancel = window.cancelAnimationFrame.bind(window);
    const frames = new Set<number>();
    window.requestAnimationFrame = (callback) => {
      const id = request((time) => {
        if (frames.delete(id)) count('frame', -1);
        callback(time);
      });
      frames.add(id);
      count('frame', 1);
      return id;
    };
    window.cancelAnimationFrame = (id) => {
      if (frames.delete(id)) count('frame', -1);
      cancel(id);
    };
  });
  /** What there is of each kind. React gives every field a listener that goes with the field. */
  const running = () =>
    page.evaluate(() =>
      [...(window as unknown as { running: Map<string, number> }).running]
        .filter(([what, count]) => count !== 0 && !what.startsWith('invalid'))
        .sort(),
    );
  const held = () => page.evaluate(() => window.replay.arena.held());
  const close = () =>
    page.evaluate(() => {
      window.replay.close();
    });
  const nothing = {
    geometries: 0,
    textures: 0,
    programs: 0,
    hasContext: false,
    isOnPage: false,
  };

  // What React and the page itself keep from the first time on.
  await open3D(page);
  await close();
  await expect(page.locator('canvas')).toHaveCount(0);
  const before = await running();

  // It opens in 3D from now on.
  for (let time = 0; time < 20; time += 1) {
    await show(page);
    await expect3D(page);
    if (time % 2 === 0) await page.keyboard.press('Space');
    if (time === 0) {
      const open = (await held()).at(-1);
      expect(open).toMatchObject({ hasContext: true, isOnPage: true });
      expect(open?.geometries).toBeGreaterThan(10);
      expect((await running()).length).toBeGreaterThan(before.length);
    }
    await close();
    await expect(page.locator('canvas')).toHaveCount(0);
  }
  expect(await running()).toEqual(before);

  await show(page);
  for (let time = 0; time < 10; time += 1) {
    await switchTo(page, '2D grid').click();
    await expect2D(page);
    await switchTo(page, '3D arena').click();
    await expect3D(page);
  }
  await close();
  await expect(page.locator('canvas')).toHaveCount(0);
  expect(await running()).toEqual(before);

  const all = await held();
  expect(all.length).toBeGreaterThan(30);
  expect(all).toEqual(all.map(() => nothing));
  // A browser says so when a page has too many of them.
  expect(warnings.filter((text) => /too many/i.test(text))).toEqual([]);
});

test('switching many times at once ends with the last choice', async ({ page }) => {
  await show(page);
  await page.evaluate(() => {
    const buttons = [...document.querySelectorAll<HTMLElement>('[role=group] button')];
    for (let time = 0; time < 25; time += 1) buttons[time % 2]?.click();
  });
  await expect3D(page);
  const held = await page.evaluate(() => window.replay.arena.held());
  expect(held.filter(({ hasContext }) => hasContext)).toHaveLength(1);
});

test('nothing is drawn while it’s paused, and once for each step', async ({ page }) => {
  await open3D(page);
  await goTo(page, 4);
  await expect.poll(async () => (await read(page)).drawn?.state).toEqual(fight.log.turns[3]?.state);
  const { draws } = await read(page);
  // The clock moves the page's frames and timers.
  await page.clock.runFor(5000);
  expect((await read(page)).draws).toBe(draws);
  await page.keyboard.press('ArrowRight');
  await expectTurn(page, 5);
  expect((await read(page)).draws).toBe(draws + 1);
});

test('it follows the size of its place and the pixels of the screen', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Only here can a test change the pixels of an open page.');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => {
    const lists: MediaQueryList[] = [];
    const matchMedia = window.matchMedia.bind(window);
    window.matchMedia = (query) => {
      const list = matchMedia(query);
      if (query.includes('resolution')) lists.push(list);
      return list;
    };
    Object.assign(window, { lists });
  });
  await open3D(page);
  const sizes = () =>
    canvas(page).evaluate((element: HTMLCanvasElement) => {
      const { width, height } = element.getBoundingClientRect();
      return {
        drawn: [element.width / width, element.height / height].map((ratio) => ratio.toFixed(1)),
        shape: (width / height).toFixed(2),
      };
    });
  const browser = await page.context().newCDPSession(page);
  const { draws } = await read(page);
  const shapes = new Set<string>();
  // The last two are the window on a sharper screen, and the page zoomed to 150% there.
  for (const [width, height, ratio, drawn] of [
    [1440, 900, 1, '1.0'],
    [1000, 900, 1, '1.0'],
    [1440, 900, 1.5, '1.5'],
    [1440, 900, 2, '2.0'],
    [960, 600, 3, '2.0'],
  ] as const) {
    await browser.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: ratio,
      mobile: false,
    });
    // This way of changing it doesn't tell the page, as zooming or another screen does.
    await page.evaluate(() => {
      for (const list of (window as unknown as { lists: MediaQueryList[] }).lists) {
        if (!list.matches) list.dispatchEvent(new Event('change'));
      }
    });
    await expect.poll(async () => (await sizes()).drawn).toEqual([drawn, drawn]);
    shapes.add((await sizes()).shape);
  }
  expect(shapes.size).toBeGreaterThan(2);
  expect((await read(page)).draws).toBeGreaterThan(draws + 3);
});

const longNames = { A: 'W'.repeat(40), B: 'A bot whose name is as long as allowed..' };
/** Beside each other in the near and the far corner, behind walls, and at both sides. */
const tight = testLog({ A: at(10, 11, 'east'), B: at(11, 11, 'west') }, [
  { events: [{ type: 'move', bot: 'A', x: 0, y: 0 }], A: at(0, 0), B: at(1, 0) },
  { events: [{ type: 'move', bot: 'A', x: 0, y: 11 }], A: at(0, 11), B: at(11, 0) },
  { events: [{ type: 'move', bot: 'A', x: 6, y: 5 }], A: at(6, 5), B: at(6, 6, 'north', 0) },
]);

for (const [width, height] of [
  [1440, 950],
  [1280, 720],
  [1000, 700],
  [800, 1000],
  [360, 740],
] as const) {
  test(`everything fits and can be read at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    // The site's header isn't made for phones yet.
    if (width < 500) await page.addStyleTag({ content: 'header { display: none !important }' });
    const traces = { B: testTrace('B', [[], [], []]) };
    await open3D(page, { log: tight, traces, cast: { names: longNames, you: 'B' } });
    await expect(arenaNames(page)).toHaveText([longNames.A, 'You']);
    for (const turn of [0, 1, 2, 3]) {
      await goTo(page, turn);
      await page.evaluate(() => {
        scrollTo(0, 0);
      });
      expect(await layoutProblems(page)).toEqual([]);
      expect(await textSmallerThan(page, 15)).toEqual([]);
      const stage = await boxOf(arena(page));
      const [a, b] = [await boxOf(arenaNames(page).nth(0)), await boxOf(arenaNames(page).nth(1))];
      for (const name of [a, b]) {
        expect(name.x).toBeGreaterThanOrEqual(stage.x);
        expect(name.y).toBeGreaterThanOrEqual(stage.y);
        expect(name.right).toBeLessThanOrEqual(stage.right);
        expect(name.bottom).toBeLessThanOrEqual(stage.bottom);
      }
      const { drawn } = await read(page);
      drawn?.bots.forEach(({ screen }, index) => {
        const name = index === 0 ? a : b;
        const x = stage.x + ((screen.x + 1) / 2) * stage.width;
        const y = stage.y + ((1 - screen.y) / 2) * stage.height;
        // Beside its own bot, which is about as big as the name.
        expect(Math.max(name.x - x, x - name.right)).toBeLessThan(60);
        expect(Math.max(name.y - y, y - name.bottom)).toBeLessThan(90);
      });
    }
    // On most computers, the arena and the controls are on the screen together.
    if (width >= 1280) {
      expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(height);
    }
    // With an explanation there too.
    await loseGraphics(page);
    await expect(problem(page)).toBeVisible();
    await expect(page.getByLabel('Show sensors')).toBeVisible();
    expect(await layoutProblems(page)).toEqual([]);
    expect((await boxOf(grid(page))).width).toBeGreaterThan(250);
    if (width >= 1280) {
      expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(height);
    }
  });
}

test('it has the same words as the 2D grid, and says what it doesn’t show', async ({ page }) => {
  await show(page, { traces: fight.traces, cast: { names, you: 'A' } });
  await goTo(page, 6);
  const words = (await arena(page).getAttribute('aria-label')) ?? '';
  expect(words).toContain('You: column 6, row 7');
  const sensors = page.getByLabel('Show sensors');
  await sensors.uncheck();
  await expect(page.getByText(/aren’t drawn in 3D yet/)).toHaveCount(0);
  await switchTo(page, '3D arena').click();
  await expect3D(page);
  await expect(page.getByRole('status').getByText('Shots, hits and sensors')).toBeVisible();
  await expect(arena(page)).toHaveAccessibleName(words);
  await expect(page.getByRole('group', { name: 'View' }).getByRole('button')).toHaveCount(2);
  // There is nothing for it to switch in 3D. In 2D it's as it was left.
  await expect(sensors).toHaveCount(0);
  await switchTo(page, '2D grid').click();
  await expect(sensors).not.toBeChecked();
});

test('the next replay opens in the view that was used last', async ({ page }) => {
  await open3D(page);
  await show(page, { log: matchFixtures['full-match'].log });
  await expect3D(page);
  await expectTurn(page, 0, matchFixtures['full-match'].log.turns.length);
  expect((await read(page)).drawn?.state).toEqual(matchFixtures['full-match'].log.initialState);

  // A match that can't be shown has no arena, and the one after it is fine.
  await show(page, { log: null });
  await expect(problem(page)).toHaveText(/damaged or incomplete/);
  await expect(page.locator('canvas')).toHaveCount(0);
  await show(page);
  await expect3D(page);

  await switchTo(page, '2D grid').click();
  await show(page);
  await expect2D(page);
});
