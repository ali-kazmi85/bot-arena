import type { Page } from '@playwright/test';
import { arena, type Shown } from './replayPage.ts';

/** Opens a replay at its start, in one of the two views, with nothing hidden. */
export async function showOpen(
  page: Page,
  shown: Pick<Shown, 'log' | 'cast' | 'traces'>,
  view: '3D arena' | '2D grid',
) {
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

export const cameraButton = (page: Page, name: RegExp) =>
  page.getByRole('group', { name: 'Camera' }).getByRole('button', { name });

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
/** What there is on the screen: the arena, and each bot's body, name, health and rays, in pixels. */
export const measure = (page: Page) =>
  page.evaluate(() => {
    const stage = document.querySelector('[role=img]');
    if (!stage) throw new Error('There is no arena.');
    const plain = ({ left, top, right, bottom }: DOMRect) => ({ left, top, right, bottom });
    const around = stage.getBoundingClientRect();
    const isDrawn = stage.querySelector('canvas') !== null;
    const drawn = isDrawn ? window.replay.arena.read().drawn : null;
    const toPixels = (box: Box): Box => ({
      left: around.left + ((box.left + 1) / 2) * around.width,
      right: around.left + ((box.right + 1) / 2) * around.width,
      top: around.top + ((1 - box.top) / 2) * around.height,
      bottom: around.top + ((1 - box.bottom) / 2) * around.height,
    });
    const partsOf = (part: string) =>
      ['A', 'B'].map((id) => {
        const found = stage.querySelector(`[data-part=${part}-${id}]`);
        if (!found) throw new Error(`There is no ${part} of ${id}.`);
        return plain(found.getBoundingClientRect());
      });
    return {
      // The 2D grid's names may be beside the grid, in the same window.
      stage: plain((isDrawn ? stage : (stage.parentElement ?? stage)).getBoundingClientRect()),
      names: [...stage.querySelectorAll('bdi')].map((name) => plain(name.getBoundingClientRect())),
      bodies: drawn ? drawn.bots.map(({ outlines }) => toPixels(outlines.body)) : partsOf('bot'),
      /** Where they stand. Unlike a body, this doesn't change its shape when a bot turns. */
      places: drawn
        ? drawn.bots.map(({ screen: { x, y } }) =>
            toPixels({ left: x, right: x, top: y, bottom: y }),
          )
        : partsOf('bot'),
      health: drawn ? drawn.bots.map(({ outlines }) => toPixels(outlines.health)) : partsOf('bars'),
      /** For each hit. */
      rays: drawn
        ? drawn.rayOutlines.map((rays) => rays.map(toPixels))
        : [...stage.querySelectorAll('[data-part=hit]')].map((hit) =>
            [...hit.querySelectorAll('path')].map((ray) => plain(ray.getBoundingClientRect())),
          ),
    };
  });
export type Measured = Awaited<ReturnType<typeof measure>>;

const overlap = (a: Box, b: Box) =>
  Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
  Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;

export const middleOf = ({ left, top, right, bottom }: Box) => ({
  x: (left + right) / 2,
  y: (top + bottom) / 2,
});

/** From a name to the middle of its own bot, and to that of the other one. */
export function gapsOf({ names, bodies }: Measured, index: number) {
  const [own, other] = [index, 1 - index].map((bot) => {
    const [name, body] = [names[index], bodies[bot]];
    if (!name || !body) throw new Error('There are two bots with names.');
    const { x, y } = middleOf(body);
    return Math.hypot(
      Math.max(name.left - x, 0, x - name.right),
      Math.max(name.top - y, 0, y - name.bottom),
    );
  }) as [number, number];
  return { own, other };
}

/** Everything that would be in the way of reading the names and the bars, or of knowing whose they are. */
export function problemsOf(measured: Measured) {
  const { stage, names, health, rays } = measured;
  const texts = [
    ...names.map((box, index) => ({ what: `name ${index}`, box })),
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
  names.forEach((box, index) => {
    // The rays are around the bots, and the 3D bars are over them on purpose.
    if (rays.flat().some((ray) => overlap(box, ray))) problems.push('a name is in a ray of a hit');
    const { own, other } = gapsOf(measured, index);
    if (other < own - 2) {
      problems.push(`name ${index} is ${(own - other).toFixed(1)} nearer to the other bot`);
    }
  });
  return problems;
}
