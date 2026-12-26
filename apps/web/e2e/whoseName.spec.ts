// Close fights of real matches: each name is by its own bot, and stays there calmly.
import { expect, type Page } from '@playwright/test';
import { arena1 } from '../../../packages/contracts/src/index.ts';
import { playMatch } from '../../../packages/engine/src/index.ts';
import { builtInPrograms } from '../../../packages/script/src/index.ts';
import { cameraButton, gapsOf, measure, middleOf, problemsOf, showOpen } from './arenaNames.ts';
import { arena, goTo, test } from './replayPage.ts';

type BuiltIn = keyof typeof builtInPrograms;
const match = (A: BuiltIn, B: BuiltIn, seed: string) => ({
  cast: { names: { A: 'Mine', B: B.charAt(0).toUpperCase() + B.slice(1) }, you: 'A' as const },
  ...playMatch({
    map: arena1,
    seed,
    scripts: { A: builtInPrograms[A], B: builtInPrograms[B] },
  }),
});
const circling = match('hunter', 'hunter', '00001d');
const fights = [
  circling,
  match('hunter', 'charger', '0000f7'),
  match('hunter', 'charger', '000064'),
  match('charger', 'sentry', '000060'),
];

const CAMERAS = ['the 2D grid', 'Overhead', 'Orbit', 'Follow'] as const;
async function open(
  page: Page,
  { log, cast }: (typeof fights)[number],
  camera: (typeof CAMERAS)[number],
) {
  const isFlat = camera === 'the 2D grid';
  await showOpen(page, { log, cast }, isFlat ? '2D grid' : '3D arena');
  if (!isFlat) await cameraButton(page, new RegExp(`^${camera}`)).click();
}

/** The most pixels from a name to the middle of its bot on average, for each size and camera. */
const GAPS = {
  '1280x800': { 'the 2D grid': 28, Overhead: 38, Orbit: 38, Follow: 63 },
  '390x844': { 'the 2D grid': 24, Overhead: 21, Orbit: 21, Follow: 33 },
};

for (const [size, gaps] of Object.entries(GAPS)) {
  for (const camera of CAMERAS) {
    test(`names are by their own bots in close fights, at ${size}, with ${camera}`, async ({
      page,
    }) => {
      const [width = 0, height = 0] = size.split('x').map(Number);
      await page.setViewportSize({ width, height });
      const wrong: string[] = [];
      const seen: number[] = [];
      for (const fight of fights) {
        await open(page, fight, camera);
        // The first ones of each match are enough, and those of the first are of all kinds.
        const turns = fight.log.turns
          .flatMap(({ state: { bots } }, index) => {
            const [a, b] = bots;
            return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) <= 1 ? [index + 1] : [];
          })
          .slice(0, 14);
        for (const turn of turns) {
          await goTo(page, turn);
          const measured = await measure(page);
          for (const problem of problemsOf(measured)) {
            wrong.push(`${fight.log.seed}, turn ${turn}: ${problem}`);
          }
          seen.push(...[0, 1].map((index) => gapsOf(measured, index).own));
        }
      }
      expect(seen.length).toBeGreaterThan(60);
      expect(wrong).toEqual([]);
      const mean = seen.reduce((sum, gap) => sum + gap, 0) / seen.length;
      expect(mean).toBeLessThan(gaps[camera]);
    });
  }
}

/** How often names went to another side in these turns before this arena, when it was smaller. */
const CHANGES = { 'the 2D grid': 6, Overhead: 7, Orbit: 11, Follow: 6 };
for (const camera of CAMERAS) {
  test(`names go around their bots calmly while those circle each other, with ${camera}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await open(page, circling, camera);
    if (camera === 'Orbit') {
      for (let time = 0; time < 4; time += 1) await page.keyboard.press('Shift+ArrowRight');
    }
    await goTo(page, 9);
    let last = await measure(page);
    let [changes, names, bots] = [0, 0, 0];
    for (let turn = 10; turn < 22; turn += 1) {
      await goTo(page, turn);
      const now = await measure(page);
      for (const index of [0, 1]) {
        const [name, bot] = (['names', 'places'] as const).map((part) => {
          const [from, to] = [last[part][index], now[part][index]];
          if (!from || !to) throw new Error('There are two bots with names.');
          const [a, b] = [middleOf(from), middleOf(to)];
          return { x: b.x - a.x, y: b.y - a.y };
        }) as [{ x: number; y: number }, { x: number; y: number }];
        if (Math.hypot(name.x - bot.x, name.y - bot.y) > 18) changes += 1;
        names += Math.hypot(name.x, name.y);
        bots += Math.hypot(bot.x, bot.y);
      }
      last = now;
    }
    expect(bots).toBeGreaterThan(200);
    expect(changes).toBeLessThanOrEqual(CHANGES[camera]);
    // In the smaller arena, it was up to 2.9 times as far as the bots went.
    expect(names / bots).toBeLessThan(2.3);
  });
}

for (const turns of [
  [5, 13],
  [60, 199],
]) {
  test(`names don’t jump about while the camera is dragged, paused at turns ${turns.join(' and ')}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const jumps: number[] = [];
    let again = 0;
    for (const turn of turns) {
      await open(page, circling, 'Overhead');
      await open(page, circling, 'Orbit');
      await goTo(page, turn);
      const { x = 0, y = 0, height = 0 } = (await arena(page).boundingBox()) ?? {};
      await page.mouse.move(x + 100, y + height / 2);
      await page.mouse.down();
      const before: { x: number; y: number }[] = [];
      const jumped = [-99, -99];
      for (let step = 0; step <= 200; step += 1) {
        await page.mouse.move(x + 100 + 2 * step, y + height / 2);
        const measured = await measure(page);
        for (const index of [0, 1]) {
          const [name, place] = [measured.names[index], measured.places[index]];
          if (!name || !place) throw new Error('There are two bots with names.');
          const { own, other } = gapsOf(measured, index);
          expect(other, `turn ${turn}, step ${step}`).toBeGreaterThan(own);
          const [from, to] = [middleOf(place), middleOf(name)];
          const offset = { x: to.x - from.x, y: to.y - from.y };
          const last = before[index] ?? offset;
          const far = Math.hypot(offset.x - last.x, offset.y - last.y);
          before[index] = offset;
          if (far <= 15) continue;
          jumps.push(far);
          if (step - (jumped[index] ?? 0) <= 7) again += 1;
          jumped[index] = step;
        }
      }
      await page.mouse.up();
    }
    // Before this arena, there were about 2 in 100 pixels, of 49 in the middle.
    expect(jumps.length).toBeLessThanOrEqual(12);
    expect(Math.max(0, ...jumps)).toBeLessThan(49);
    expect(again).toBe(0);
  });
}
