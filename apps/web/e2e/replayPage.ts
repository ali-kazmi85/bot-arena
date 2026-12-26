// The page with a replay, and what its tests have in common.
import { expect, test as base, type Page } from '@playwright/test';
import { matchFixtures } from '../../../packages/contracts/fixtures/index.ts';
import { at, testLog, testTrace } from '../src/replay/testMatch.ts';
import type { ReplayPage } from './replay/page.tsx';
import { bundle, openTestPage, type PageFiles } from './testPage.ts';

declare global {
  interface Window {
    replay: ReplayPage;
  }
}

/** `replayPage` is a page without a replay yet, whose clock only moves when a test moves it. */
export const test = base.extend<{ replayPage: undefined }, { files: PageFiles }>({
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

export type Shown = Parameters<ReplayPage['show']>[0];
export const names = { A: 'Hunter', B: 'Sentry' };
export const fight = matchFixtures['move-failures'];

type View = Parameters<ReplayPage['show']>[1];
const showIn =
  (view: View) =>
  (page: Page, shown: Partial<Shown> = {}) =>
    page.evaluate(
      ([props, chosen]) => {
        window.replay.show(props, chosen ?? undefined);
      },
      [
        {
          log: fight.log,
          cast: { names },
          kind: 'practice' as const,
          // At the start, wherever the first hit is.
          start: { turn: 0, seen: 0 },
          ...shown,
        },
        view ?? null,
      ] as const,
    );
/** Shows a match in the view that was used last, which is the 3D arena at first. */
export const show = showIn(undefined);
/** Shows a match to a player who has chosen the 2D grid. */
export const showInGrid = showIn('2D grid');
export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
export const timeline = (page: Page) => page.getByRole('slider', { name: 'Turn' });
export const arena = (page: Page) => page.getByRole('img', { name: 'health' });
export const arenaNames = (page: Page) => arena(page).locator('bdi');
export const part = (page: Page, name: string) => page.locator(`[data-part="${name}"]`);
export const expectTurn = (page: Page, turn: number, last = fight.log.turns.length) =>
  expect(
    page.getByText(turn === 0 ? `Start of ${last} turns` : `Turn ${turn} of ${last}`, {
      exact: true,
    }),
  ).toBeVisible();
export const goTo = (page: Page, turn: number) => timeline(page).fill(String(turn));
/** Plays for this long with few frames, since drawing is slow without a graphics card. */
export async function play(page: Page, ms: number) {
  // The first frame only starts the clock, and a frame never counts for more than 100 ms.
  await page.clock.fastForward(16);
  for (let left = ms; left > 0; left -= 90) await page.clock.fastForward(Math.min(left, 90));
}

const energy = [
  { x: 6, y: 7 },
  { x: 2, y: 2 },
  { x: 10, y: 9 },
  { x: 9, y: 4 },
];
/** Turns that together have every effect, in several directions, with bot A's sensors. */
export const everyEffect = {
  cast: { names, you: 'A' as const },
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
