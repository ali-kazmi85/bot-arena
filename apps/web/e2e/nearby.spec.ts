// Bots close to each other: both names and both health bars can be read, in both viewers and with
// every camera, also during a hit, and names don't jump about.
import { expect, type Page } from '@playwright/test';
import { arena1, type EventLog, type MatchEvent } from '../../../packages/contracts/src/index.ts';
import { playMatch } from '../../../packages/engine/src/index.ts';
import { builtInPrograms } from '../../../packages/script/src/index.ts';
import { at, testLog, testTrace, type TestTurn } from '../src/replay/testMatch.ts';
import { colorsAt, distance } from './page.ts';
import { arena, button, goTo, names, test, type Shown } from './replayPage.ts';

const YELLOW = 'rgb(255, 225, 74)';
const PINK = 'rgb(255, 92, 147)';

type View = '3D arena' | '2D grid';
async function show(page: Page, shown: Pick<Shown, 'log' | 'cast' | 'traces'>, view: View) {
  await page.evaluate(
    ([props, chosen]) => {
      window.replay.show(props, chosen);
    },
    [{ kind: 'practice' as const, start: { turn: 0, seen: 0 }, ...shown }, view] as const,
  );
  await arena(page).waitFor();
  await page.evaluate(() => {
    scrollTo(0, 0);
  });
}

const isWall = (x: number, y: number) => arena1.walls.some((wall) => wall.x === x && wall.y === y);
const isFree = ({ x, y }: { x: number; y: number }) =>
  x >= 0 && y >= 0 && x < 12 && y < 12 && !isWall(x, y);
/** In every corner, at every edge and in the middle. */
const ANCHORS = [0, 5, 11].flatMap((x) => [0, 6, 11].map((y) => ({ x, y })));
const OFFSETS = [-1, 0, 1].flatMap((x) => [-1, 0, 1].map((y) => ({ x, y })));
/** Two bots beside each other in every direction, and two cells apart in the same row or column. */
const pairs = ANCHORS.flatMap((a) =>
  [...OFFSETS, { x: 2, y: 0 }, { x: 0, y: 2 }, { x: -2, y: 0 }, { x: 0, y: -2 }]
    .filter(({ x, y }) => x !== 0 || y !== 0)
    .map(({ x, y }) => ({ a, b: { x: a.x + x, y: a.y + y } })),
).filter(({ a, b }) => isFree(a) && isFree(b));

/** Both shoot and hit each other. In every third pair, a bot is destroyed by that. */
const hits = (
  a: { x: number; y: number },
  b: { x: number; y: number },
  index: number,
): TestTurn => {
  const [healthA, healthB] = [index % 3 === 1 ? 0 : 2, index % 3 === 2 ? 0 : 2];
  const events: MatchEvent[] = [
    { type: 'shot', bot: 'A', ...b },
    { type: 'shot', bot: 'B', ...a },
    { type: 'hit', bot: 'A', health: healthA },
    { type: 'hit', bot: 'B', health: healthB },
  ];
  // Energy all around the first bot, wherever there is room.
  const pickups = [
    { x: a.x + 1, y: a.y - 1 },
    { x: a.x - 1, y: a.y - 1 },
    { x: a.x - 1, y: a.y + 1 },
    { x: a.x + 1, y: a.y + 1 },
  ].filter((cell) => isFree(cell) && (cell.x !== b.x || cell.y !== b.y));
  return { events, A: at(a.x, a.y, 'east', healthA), B: at(b.x, b.y, 'west', healthB), pickups };
};
const [first] = pairs;
if (!first) throw new Error('There are no pairs.');
const close: EventLog = testLog(
  { A: at(first.a.x, first.a.y), B: at(first.b.x, first.b.y) },
  pairs.map(({ a, b }, index) => hits(a, b, index)),
);
/** The radar and a scan of the cell of the other bot, on every turn. */
const traces = {
  A: testTrace(
    'A',
    pairs.map(({ b }) => [
      { node: 1, sensor: 'radar', result: 'ahead' },
      { node: 2, sensor: 'scan', result: 'enemy', ...b },
    ]),
  ),
};

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
/** What there is on the screen: the arena, and each bot's name, health and rays, in pixels. */
const measure = (page: Page) =>
  page.evaluate(() => {
    const stage = document.querySelector('[role=img]');
    if (!stage) throw new Error('There is no arena.');
    const plain = ({ left, top, right, bottom }: DOMRect) => ({ left, top, right, bottom });
    const around = stage.getBoundingClientRect();
    const labels = [...stage.querySelectorAll('bdi')].map((label) =>
      plain(label.getBoundingClientRect()),
    );
    const isDrawn = stage.querySelector('canvas') !== null;
    const drawn = isDrawn ? window.replay.arena.read().drawn : null;
    const toPixels = (box: Box): Box => ({
      left: around.left + ((box.left + 1) / 2) * around.width,
      right: around.left + ((box.right + 1) / 2) * around.width,
      top: around.top + ((1 - box.top) / 2) * around.height,
      bottom: around.top + ((1 - box.bottom) / 2) * around.height,
    });
    const bars = ['A', 'B'].map((id) => stage.querySelector(`[data-part=bars-${id}]`));
    const flat = [...stage.querySelectorAll('[data-part=hit]')].map((hit) =>
      plain(hit.getBoundingClientRect()),
    );
    return {
      // The 2D grid's names may be beside the grid, in the same window.
      stage: plain((isDrawn ? stage : (stage.parentElement ?? stage)).getBoundingClientRect()),
      names: labels,
      health: drawn
        ? drawn.bots.map(({ outlines }) => toPixels(outlines.health))
        : bars.map((row) => plain((row ?? stage).getBoundingClientRect())),
      rays: drawn ? drawn.hitOutlines.map(toPixels) : flat,
    };
  });

const overlap = (a: Box, b: Box) =>
  Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
  Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
/** Everything that would be in the way of reading the names and the bars. */
function problemsOf({ stage, names: labels, health, rays }: Awaited<ReturnType<typeof measure>>) {
  const texts = [
    ...labels.map((box, index) => ({ what: `name ${index}`, box })),
    ...health.map((box, index) => ({ what: `health ${index}`, box })),
  ];
  const problems = texts.flatMap(({ what, box }, index) => [
    ...(box.left < stage.left - 0.5 || box.right > stage.right + 0.5 ? [`${what} is cut off`] : []),
    ...(box.top < stage.top - 0.5 || box.bottom > stage.bottom + 0.5 ? [`${what} is cut off`] : []),
    ...texts
      .slice(index + 1)
      .filter((other) => overlap(box, other.box))
      .map((other) => `${what} is over ${other.what}`),
  ]);
  // The rays are around the bots, and the 3D bars are over them on purpose.
  for (const box of labels) {
    if (rays.some((ray) => overlap(box, ray))) problems.push('a name is in the rays of a hit');
  }
  return problems;
}

const casts = {
  'usual names': { names, you: 'A' as const },
  'long names': { names: { A: 'W'.repeat(20), B: 'M'.repeat(20) } },
  'two equal names': { names: { A: 'Hunter', B: 'Hunter' } },
};
const cameraButton = (page: Page, name: RegExp) =>
  page.getByRole('group', { name: 'Camera' }).getByRole('button', { name });
/** Shift with these, that often: around the arena and up, as far as each goes. */
const ANGLES = [
  ['ArrowRight', 0, 'ArrowUp', 0],
  ['ArrowRight', 5, 'ArrowUp', 1],
  ['ArrowRight', 7, 'ArrowUp', 6],
  ['ArrowRight', 5, 'ArrowDown', 6],
] as const;

for (const size of ['1280x800', '390x844'] as const) {
  for (const [kind, cast] of Object.entries(casts)) {
    test(`${kind} and health can be read when the bots are close and hit, at ${size}`, async ({
      page,
    }) => {
      const [width = 0, height = 0] = size.split('x').map(Number);
      await page.setViewportSize({ width, height });
      const wrong: string[] = [];
      let checked = 0;
      const check = async (camera: string) => {
        for (const [index, { a, b }] of pairs.entries()) {
          await goTo(page, index + 1);
          const measured = await measure(page);
          expect(measured.names).toHaveLength(2);
          expect(measured.rays).toHaveLength(2);
          checked += 1;
          for (const problem of problemsOf(measured)) {
            wrong.push(`${camera}, ${a.x},${a.y} and ${b.x},${b.y}: ${problem}`);
          }
        }
      };
      await show(page, { log: close, traces, cast }, '2D grid');
      await check('2D');
      await show(page, { log: close, traces, cast }, '3D arena');
      await check('overhead');
      await cameraButton(page, /^Follow/).click();
      await check('follow');
      await cameraButton(page, /^Orbit/).click();
      for (const [around, times, up, steps] of ANGLES) {
        for (let time = 0; time < times; time += 1) await page.keyboard.press(`Shift+${around}`);
        for (let time = 0; time < steps; time += 1) await page.keyboard.press(`Shift+${up}`);
        await check(
          `orbit ${JSON.stringify(await page.evaluate(() => window.replay.arena.read().drawn?.camera))}`,
        );
      }
      expect(checked).toBe(pairs.length * (3 + ANGLES.length));
      expect(wrong).toEqual([]);
    });
  }
}

for (const view of ['3D arena', '2D grid'] as const) {
  test(`every bar has its color on the screen while both bots are hit, in the ${view}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await show(page, { log: close, traces, cast: casts['usual names'] }, view);
    for (const [index, { a, b }] of pairs.entries()) {
      // In the middle of the arena, where the bots are beside each other.
      if (a.x !== 5 || a.y !== 6) continue;
      await goTo(page, index + 1);
      const { health } = await measure(page);
      const points = health.flatMap(({ left, right, top, bottom }) =>
        [1, 3, 5].map((part) => [left + ((right - left) * part) / 6, (top + bottom) / 2] as const),
      );
      const colors = await colorsAt(page, points);
      const [healthA, healthB] = [index % 3 === 1 ? 0 : 2, index % 3 === 2 ? 0 : 2];
      const isFull = colors.map((color, bar) => distance(color, bar < 3 ? YELLOW : PINK) < 40);
      const expected = [healthA, healthB].flatMap((left) => [0, 1, 2].map((bar) => bar < left));
      expect(isFull, `${a.x},${a.y} and ${b.x},${b.y}`).toEqual(expected);
    }
  });
}

/** Real matches in which the bots spend many turns close to each other. */
const dances = (
  [
    ['hunter', 'charger', '000006'],
    ['hunter', 'hunter', '000002'],
  ] as const
).map(
  ([A, B, seed]) =>
    playMatch({
      map: arena1,
      seed,
      scripts: { A: builtInPrograms[A], B: builtInPrograms[B] },
    }).log,
);

for (const view of ['3D arena', '2D grid'] as const) {
  for (const speed of ['1x', '4x'] as const) {
    test(`names glide with the bots and never flicker, in the ${view} at ${speed}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      let [farthest, travelled] = [0, 0];
      // Whole frames of the browser: three of them at 1x, where a move takes 25, and each of 6 at 4x.
      const step = speed === '1x' ? 48 : 16;
      const frames = Math.floor((speed === '1x' ? 10_000 : 2500) / step);
      for (const log of dances) {
        await show(page, { log, cast: casts['usual names'] }, view);
        await page.getByRole('combobox', { name: 'Speed' }).selectOption(speed);
        // From here on the bots go around each other, and each name stays on the outer side.
        await goTo(page, 8);
        await button(page, 'Play').click();
        // The first frame only starts the clock.
        await page.clock.runFor(16);
        let last = await measure(page);
        let back = 0;
        /** The way that each name went in the last frame. */
        const ways: (readonly [number, number])[] = [];
        for (let frame = 0; frame < frames; frame += 1) {
          await page.clock.runFor(step);
          const now = await measure(page);
          now.names.forEach((name, index) => {
            const before = last.names[index] ?? name;
            const [across, down] = [name.left - before.left, name.top - before.top];
            farthest = Math.max(farthest, Math.hypot(across, down));
            travelled += Math.hypot(across, down);
            // Forth and back again in two frames would be a flicker.
            const [x, y] = ways[index] ?? [0, 0];
            if (across * x < -1 || down * y < -1) back += 1;
            ways[index] = [across, down];
          });
          last = now;
        }
        expect(back).toBe(0);
      }
      // From one side of a bot to the other, with a cell on the way, a name goes about 230 pixels at
      // most, and fastest in the middle, at 1.5 times the average. A jump would be all of it at once.
      expect(farthest).toBeLessThan((230 * 1.5) / (speed === '1x' ? 8 : 6));
      // Or there would have been nothing to see.
      expect(travelled).toBeGreaterThan(500);
    });
  }
}

test('names stay where they are while the replay is paused', async ({ page }) => {
  const [log] = dances;
  if (!log) throw new Error('There is no match.');
  for (const view of ['3D arena', '2D grid'] as const) {
    await show(page, { log, cast: casts['usual names'] }, view);
    for (const turn of [5, 6, 7]) {
      await goTo(page, turn);
      const before = await measure(page);
      await page.clock.runFor(2000);
      expect(await measure(page)).toEqual(before);
    }
  }
});

test('with reduced motion, a name is at once where it stays until the next turn', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const [log] = dances;
  if (!log) throw new Error('There is no match.');
  for (const view of ['3D arena', '2D grid'] as const) {
    await show(page, { log, cast: casts['usual names'] }, view);
    const jumped = [];
    for (let turn = 1; turn <= 12; turn += 1) {
      await goTo(page, turn);
      jumped.push((await measure(page)).names);
    }
    await goTo(page, 0);
    await button(page, 'Play').click();
    const seen: string[] = [];
    const settled = new Set([...jumped].map((places) => JSON.stringify(places)));
    for (let time = 0; time < 11_000; time += 100) {
      await page.clock.runFor(100);
      seen.push(JSON.stringify((await measure(page)).names));
    }
    // Before the first turn it's where it is at the start.
    const others = [...new Set(seen)].filter((places) => !settled.has(places));
    expect(others.length).toBeLessThanOrEqual(1);
    expect(new Set(seen).size).toBeGreaterThan(3);
  }
});
