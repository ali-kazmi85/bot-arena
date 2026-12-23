// The page with a replay, and what its tests have in common.
import { expect, test as base, type Page } from '@playwright/test';
import { matchFixtures } from '../../../packages/contracts/fixtures/index.ts';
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

export const show = async (page: Page, shown: Partial<Shown> = {}) => {
  await page.evaluate(
    (props) => {
      window.replay.show(props);
    },
    { log: fight.log, cast: { names }, kind: 'practice' as const, ...shown },
  );
};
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
