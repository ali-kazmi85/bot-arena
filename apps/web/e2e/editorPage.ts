// What the tests of the block editor's screen share.
import { expect, type Page } from '@playwright/test';
import { builtInBots } from '../../../packages/script/src/index.ts';
import { boxOf } from './page.ts';

export const text = (id: string) => builtInBots.find((bot) => bot.id === id)?.text ?? '';
export const move = { astVersion: 1, body: [{ id: 1, type: 'move' }] };
export const blockScript = (name: string, content: object = { program: move }) =>
  JSON.stringify({
    format: 'draft' in content ? 2 : 1,
    name,
    content: { type: 'blocks', ...content },
  });

export const workspace = (page: Page) => page.getByRole('region', { name: 'Blocks workspace' });
export const blocks = (page: Page, type: string) =>
  workspace(page).locator(`.${type}.blocklyDraggable`);
export const problems = (page: Page) => page.getByRole('region', { name: /problems? to fix/ });
export const counter = (page: Page) => page.getByText(/ nodes, /);
export const undo = (page: Page) => page.getByRole('button', { name: 'Undo' });

/** Blockly draws a change in the next frame, so where blocks are is only known after that. */
export const drawnAll = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((done) => {
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            done();
          }),
        );
      }),
  );

/** The panel's text has a line break after every line. */
export const asText = (page: Page) => page.locator('pre');
export const expectText = (page: Page, expected: string) =>
  expect.poll(async () => (await asText(page).textContent())?.trimEnd()).toBe(expected);

/** Drags a block out of the palette, so that its top left corner is at a point of the window. */
export async function drag(page: Page, tile: string, to: { x: number; y: number }) {
  const label = page.locator('.blocklyFlyout').getByText(tile, { exact: true });
  // In a low window, the palette scrolls.
  const { bottom } = await boxOf(page.locator('.injectionDiv'));
  await page.mouse.move(100, 200);
  await expect(async () => {
    if ((await boxOf(label)).bottom <= bottom - 12) return;
    await page.mouse.wheel(0, 60);
    expect((await boxOf(label)).bottom).toBeLessThanOrEqual(bottom - 12);
  }).toPass({ intervals: [50] });
  const from = await boxOf(label);
  const [x, y] = [from.x + 4, from.y + 8];
  const edge = await boxOf(
    page.locator('.blocklyFlyout .blocklyDraggable', { hasText: tile.replaceAll(' ', '\u00a0') }),
  );
  const target = [to.x + x - edge.x, to.y + y - edge.y] as const;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(target[0] + 60, target[1] + 40, { steps: 6 });
  await page.mouse.move(target[0], target[1], { steps: 6 });
  await page.mouse.up();
}
