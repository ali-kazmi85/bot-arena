// How much room the arena has in a replay, and that everything around it fits.
import { expect, type Page } from '@playwright/test';
import type { EventLog } from '../../../packages/contracts/src/index.ts';
import { at, testLog, testTrace } from '../src/replay/testMatch.ts';
import { boxOf, layoutProblems, textSmallerThan } from './page.ts';
import {
  arena,
  button,
  goTo,
  names,
  part,
  play,
  test,
  timeline,
  type Shown,
} from './replayPage.ts';

type View = '3D arena' | '2D grid';
const VIEWS: View[] = ['3D arena', '2D grid'];

/**
 * What the arena was before #135, measured in the same way: the floor's width and height on the
 * screen, of a match with a heading of one line.
 */
const BEFORE = {
  '1280x800': { '3D arena': [492.3, 307.4], '2D grid': [320.7, 320.7] },
  '1440x900': { '3D arena': [694.1, 433.8], '2D grid': [460, 460] },
  '768x1024': { '3D arena': [706.8, 442.1], '2D grid': [554.4, 554.4] },
  '390x844': { '3D arena': [343.8, 214.9], '2D grid': [358, 358] },
} as const;
const SIZES = Object.keys(BEFORE) as (keyof typeof BEFORE)[];

/** The bots are in opposite corners of the floor, first in two and then in the other two. */
const corners = testLog({ A: at(0, 11), B: at(11, 0) }, [
  {
    events: [{ type: 'idle', bot: 'A', reason: 'script-ended' }],
    A: at(0, 0),
    B: at(11, 11),
  },
]);
const traces = { A: testTrace('A', [[]]) };
const you = { names, you: 'A' as const };
/** As it is after a test of a script against a rival, with all that the header can have. */
const next = 'Next: challenge Sentry';
const cases: Record<string, Partial<Shown>> = {
  'a known match': { cast: you },
  'a match just run': { cast: you, isHidden: true, next },
  'a match with long names': {
    cast: { names: { A: 'W'.repeat(40), B: 'M'.repeat(40) }, you: 'A' },
    isHidden: true,
    next,
  },
};
/** The text of other computers can be a little wider or narrower. */
const SPACINGS = { 'the usual': '0', wider: '0.01em', narrower: '-0.01em' };

async function show(page: Page, shown: Partial<Shown> & Pick<Shown, 'log'>, view: View) {
  await page.evaluate(
    ([props, chosen]) => {
      window.replay.show(props, chosen);
    },
    [
      { kind: 'practice' as const, start: { turn: 0, seen: 0 }, cast: you, ...shown },
      view,
    ] as const,
  );
  await arena(page).waitFor();
  await page.evaluate(() => {
    scrollTo(0, 0);
  });
}
async function resize(page: Page, size: string) {
  const [width = 0, height = 0] = size.split('x').map(Number);
  await page.setViewportSize({ width, height });
  return { width, height };
}

/** The floor's width and height on the screen. The middles of its corner cells are 11 cells apart. */
async function floorOf(page: Page, view: View): Promise<[number, number]> {
  if (view === '2D grid') {
    const { width, height } = await boxOf(part(page, 'floor'));
    return [width, height];
  }
  const stage = await boxOf(arena(page));
  const apart = async () => {
    const bots = await page.evaluate(() => window.replay.arena.read().drawn?.bots);
    const [a, b] = bots ?? [];
    if (!a || !b) throw new Error('Nothing was drawn.');
    return [
      (Math.abs(a.screen.x - b.screen.x) / 2) * stage.width * (12 / 11),
      (Math.abs(a.screen.y - b.screen.y) / 2) * stage.height * (12 / 11),
    ] as const;
  };
  const [across] = await apart();
  await goTo(page, 1);
  const [, down] = await apart();
  await goTo(page, 0);
  return [across, down];
}

/** What a player needs to watch a match. */
const controlsOf = (page: Page) => ({
  timeline: timeline(page),
  'Step back': button(page, 'Step back'),
  Play: button(page, 'Play'),
  'Step forward': button(page, 'Step forward'),
  Speed: page.getByRole('combobox', { name: 'Speed' }),
  'Steady speed': page.getByRole('checkbox', { name: 'Steady speed' }),
  Sound: page.getByRole('switch', { name: 'Sound' }),
  'Keyboard help': button(page, 'Keyboard help'),
});

for (const size of SIZES) {
  for (const [spacing, letters] of Object.entries(SPACINGS)) {
    test(`the arena is big and everything fits at ${size}, with ${spacing} letters`, async ({
      page,
    }) => {
      const { width, height } = await resize(page, size);
      await page.addStyleTag({ content: `* { letter-spacing: ${letters} !important }` });
      for (const [name, shown] of Object.entries(cases)) {
        for (const view of VIEWS) {
          await show(page, { log: corners, traces, ...shown }, view);
          const what = `${name}, ${view}`;
          await expect(page.getByRole('alert')).toHaveCount(0);
          expect(await layoutProblems(page), what).toEqual([]);
          expect(await textSmallerThan(page, 15), what).toEqual([]);

          const [across, down] = await floorOf(page, view);
          const [wide, high] = BEFORE[size][view];
          // Half of a pixel is lost to rounding.
          expect(across, what).toBeGreaterThan(wide - 0.5);
          expect(down, what).toBeGreaterThan(high - 0.5);
          if (size !== '1280x800') continue;
          if (view === '3D arena') {
            expect((across * down) / (wide * high), what).toBeGreaterThan(1.4);
          }
          // Nothing has been scrolled, and nothing can be.
          expect(await page.evaluate(() => scrollY)).toBe(0);
          expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(height);
          for (const [control, locator] of Object.entries(controlsOf(page))) {
            const { x, y, right, bottom } = await boxOf(locator);
            const isInWindow = x >= 0 && y >= 0 && right <= width && bottom <= height;
            expect(isInWindow, `${control}, ${what}`).toBe(true);
          }
        }
      }
    });
  }
}

const wait = { events: [{ type: 'turn' as const, bot: 'A' as const, facing: 'north' as const }] };
const waits = (count: number) => Array.from({ length: count }, () => wait);
const long = (end: Pick<EventLog['result'], 'winner' | 'reason'>) =>
  testLog({ A: at(2, 2), B: at(9, 9) }, waits(200), end);
const endings = [
  [{ winner: 'A', reason: 'turn-limit-energy' }, 'You beat Sentry on turn 200, with more energy'],
  [
    { winner: 'B', reason: 'turn-limit-energy' },
    'You lost to Sentry on turn 200, with less energy',
  ],
  [{ winner: null, reason: 'turn-limit' }, 'You drew with Sentry on turn 200'],
] as const;

/** Every end, in either view and with a short or a long name, told in either way. */
const tellings = endings.flatMap((ending, index) =>
  (['Sentry', 'W'.repeat(20)] as const).map((opponent, other) => ({
    ...{ ending, opponent },
    view: VIEWS[(index + other) % 2] ?? '3D arena',
  })),
);

for (const size of ['1280x800', '1440x900', '1000x768', '768x1024', '390x844']) {
  for (const way of ['by “Show result”', 'by its last turn'] as const) {
    test(`the arena keeps its size and place when the result is told ${way}, at ${size}`, async ({
      page,
    }) => {
      await resize(page, size);
      const heading = page.getByRole('heading', { level: 1 });
      const lines = () =>
        heading.evaluate((element) => {
          const range = document.createRange();
          range.selectNodeContents(element);
          const { height } = range.getBoundingClientRect();
          return Math.round(height / parseFloat(getComputedStyle(element).lineHeight));
        });
      let most = 0;
      for (const { ending, opponent, view } of tellings) {
        const [end, told] = ending;
        const cast = { names: { A: 'Mine', B: opponent }, you: 'A' as const };
        await show(page, { log: long(end), cast, isHidden: true, next }, view);
        const places = async () => {
          await page.evaluate(() => {
            scrollTo(0, 0);
          });
          return Promise.all([arena(page), timeline(page), button(page, 'Step back')].map(boxOf));
        };
        await expect(heading).toContainText('against');
        const before = await places();
        if (way === 'by “Show result”') await button(page, 'Show result').click();
        else {
          await goTo(page, 199);
          await button(page, 'Play').click();
          await play(page, 900);
        }
        await expect(heading).toHaveText(told.replace('Sentry', opponent));
        expect(await places(), `${told}, ${view}`).toEqual(before);
        expect(await layoutProblems(page)).toEqual([]);
        most = Math.max(most, await lines());
      }
      // Or this would have shown nothing.
      expect(most).toBeGreaterThan(1);
    });
  }
}

test('the room that is kept for a result says nothing about this match', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const pages = new Set<string>();
  for (const [end] of endings) {
    await show(page, { log: long(end), isHidden: true }, '2D grid');
    // Neither to somebody who looks at it nor to a screen reader.
    const said = await page.locator('main').ariaSnapshot();
    expect(said).not.toMatch(/drew|beat|lost|turn limit|of 200|with more|with less/i);
    const html = await page.locator('main').innerHTML();
    // React counts its IDs on from match to match.
    pages.add(html.replace(/_r_\w+_/g, 'id'));
  }
  expect(pages.size).toBe(1);
});
