// A match whose result is hidden until it's over, one whose result is known, and how both play
// through quiet parts. On a page of its own that can show any match, whose clock the tests move.
import { expect, type Page } from '@playwright/test';
import { arena1, type EventLog } from '../../../packages/contracts/src/index.ts';
import { playMatch } from '../../../packages/engine/src/index.ts';
import { builtInPrograms, parseScript } from '../../../packages/script/src/index.ts';
import { at, testLog, type TestTurn } from '../src/replay/testMatch.ts';
import { boxOf, layoutProblems, textSmallerThan } from './page.ts';
import {
  arena,
  button,
  everyEffect,
  goTo,
  names,
  part,
  test,
  timeline,
  type Shown,
} from './replayPage.ts';

type View = '2D grid' | '3D arena';
const VIEWS: View[] = ['2D grid', '3D arena'];
const you = { names, you: 'A' as const };

interface Options {
  view?: View;
  isSteady?: boolean;
}
/** Shows a match as the game does: `known` with its result, or else as one that was just run. */
async function show(
  page: Page,
  shown: Partial<Shown> & Pick<Shown, 'log'>,
  { view = '2D grid', isSteady = false }: Options = {},
) {
  const match = { cast: you, kind: 'practice' as const, ...shown };
  await page.evaluate(
    ([props, chosen, steady]) => {
      window.replay.show(props, chosen, steady);
    },
    [match, view, isSteady] as const,
  );
  if (view === '3D arena') await expect(arena(page).locator('canvas')).toHaveCount(1);
}
const justRun = { isHidden: true, startsItself: true };

const heading = (page: Page) => page.getByRole('heading', { level: 1 });
const counter = (page: Page) =>
  page.getByRole('region', { name: 'Replay' }).locator('p:has(> strong)');
const markers = (page: Page) => page.getByRole('list', { name: 'Key moments' }).getByRole('button');
const steady = (page: Page) => page.getByRole('checkbox', { name: 'Steady speed' });
const result = (page: Page) => button(page, 'Show result');
const fromStart = (page: Page) => button(page, 'Watch from the beginning');
const spoken = (page: Page) => page.locator('main [role=status]');
const turnNow = async (page: Page) => Number(await timeline(page).inputValue());
const ENDING = 'No more hits or energy before the end, so the rest plays quickly.';
const QUIET = 'Nothing much happens for a while, so this part plays faster.';

const wait: TestTurn = { events: [{ type: 'turn', bot: 'A', facing: 'north' }] };
const waits = (count: number) => Array.from({ length: count }, () => wait);
const hit = (health = 2): TestTurn => ({
  events: [
    { type: 'shot', bot: 'A', x: 6, y: 5 },
    { type: 'hit', bot: 'B', health },
  ],
  B: at(6, 5, 'west', health),
});
const start = { A: at(3, 5, 'east'), B: at(6, 5, 'west') };
type End = Parameters<typeof testLog>[2];
const log = (turns: TestTurn[], end?: End) => testLog(start, turns, end);

/** Eight turns that are the same in each match, with a hit and a pickup, and then other futures. */
const past: TestTurn[] = [
  ...waits(2),
  hit(),
  wait,
  {
    events: [
      { type: 'move', bot: 'A', x: 4, y: 5 },
      { type: 'pickup', bot: 'A', x: 4, y: 5, health: 3 },
    ],
    A: at(4, 5, 'east'),
    pickups: [],
  },
  ...waits(3),
];
const bothDie: TestTurn = {
  events: [
    { type: 'shot', bot: 'A', x: 6, y: 5 },
    { type: 'shot', bot: 'B', x: 4, y: 5 },
    { type: 'hit', bot: 'A', health: 0 },
    { type: 'hit', bot: 'B', health: 0 },
  ],
  A: at(4, 5, 'east', 0),
  B: at(6, 5, 'west', 0),
};
const lose: TestTurn = {
  events: [
    { type: 'shot', bot: 'B', x: 4, y: 5 },
    { type: 'hit', bot: 'A', health: 0 },
  ],
  A: at(4, 5, 'east', 0),
};
const futures: Record<string, { log: EventLog; heading: string }> = {
  'a win': {
    log: log([...past, hit(1), hit(0)], { winner: 'A', reason: 'destroyed' }),
    heading: 'You beat Sentry on turn 10',
  },
  'a loss': {
    log: log([...past, ...waits(30), lose], { winner: 'B', reason: 'destroyed' }),
    heading: 'You lost to Sentry on turn 39',
  },
  'a draw at the turn limit': {
    log: log([...past, ...waits(192)], { winner: null, reason: 'turn-limit' }),
    heading: 'You drew with Sentry on turn 200',
  },
  'a win by energy at the turn limit': {
    log: log([...past, ...waits(192)], { winner: 'A', reason: 'turn-limit-energy' }),
    heading: 'You beat Sentry on turn 200, with more energy',
  },
  'a loss by energy with both destroyed': {
    log: log([...past, bothDie], { winner: 'B', reason: 'destroyed-energy' }),
    heading: 'You lost to Sentry on turn 9, with less energy',
  },
};
const ends = Object.entries(futures);

/** All that the page has: what can be seen, what can't, names for screen readers and values. */
const everything = (page: Page) =>
  page.evaluate(() => ({
    title: document.title,
    // React counts its IDs on from match to match.
    html: document.querySelector('main')?.innerHTML.replace(/_r_\w+_/g, 'id'),
    values: [...document.querySelectorAll('input, select')].map((field) => {
      const { value, max } = field as HTMLInputElement;
      return `${value} ${max}`;
    }),
    arena: window.replay.arena.read().drawn,
  }));

for (const view of VIEWS) {
  test(`a hidden match is the same page, whatever comes later, in the ${view}`, async ({
    page,
  }) => {
    test.slow();
    const seen: Awaited<ReturnType<typeof everything>>[][] = [];
    for (const [, { log }] of ends) {
      const pages: (typeof seen)[number] = [];
      // At a steady speed, since slowing down is a hint that there is something to come.
      await show(page, { log, ...justRun }, { view, isSteady: true });
      pages.push(await everything(page));
      // The turns that they share, ten times in each. The last one has what comes later at its end.
      for (let step = 0; step < 79; step += 1) {
        await page.clock.runFor(80);
        pages.push(await everything(page));
      }
      expect(await turnNow(page)).toBe(8);
      for (const turn of [7, 2, 0, 5, 8]) {
        await goTo(page, turn);
        pages.push(await everything(page));
      }
      seen.push(pages);
    }
    const [first, ...others] = seen;
    expect(new Set(first?.map((one) => JSON.stringify(one))).size).toBeGreaterThan(20);
    for (const [index, other] of others.entries()) {
      for (const [step, one] of other.entries()) {
        expect(one, `${ends[index + 1]?.[0]}, step ${step}`).toEqual(first?.[step]);
      }
    }
  });
}

/** The shots of `lose` and `bothDie`, which only hurt. The player's bot goes on to act. */
const hurt: TestTurn = {
  events: [
    { type: 'shot', bot: 'B', x: 4, y: 5 },
    { type: 'hit', bot: 'A', health: 2 },
    { type: 'turn', bot: 'A', facing: 'north' },
  ],
  A: at(4, 5, 'north', 2),
};
const bothHurt: TestTurn = {
  events: bothDie.events.map((event) => (event.type === 'hit' ? { ...event, health: 2 } : event)),
  A: at(4, 5, 'east', 2),
  B: at(6, 5, 'west', 2),
};
const LAST = 9;

for (const view of VIEWS) {
  test(`a last turn is the same page as that turn of a longer match, in the ${view}`, async ({
    page,
  }) => {
    test.slow();
    const typed = 'loop { turn left }';
    const { program } = parseScript(typed);
    if (!program) throw new Error('The script has errors.');
    const scripts = { A: program, B: builtInPrograms.sentry };
    const { traces } = playMatch({ map: arena1, seed: '000004', scripts });
    const script = { id: 'a', content: { type: 'text' as const, text: typed } };
    const near = { A: at(4, 5, 'east'), B: at(6, 5, 'west') };
    const match = (turns: TestTurn[], end: End) =>
      testLog(near, [...waits(LAST - 1), ...turns], end);

    /** The page in each step of two frames from the start of the turn, and once it's over. */
    const watch = async (log: EventLog, count: number) => {
      const turns = traces.A.turns.slice(0, log.turns.length);
      // The script only turns, so it's there if the bot does nothing else.
      const shoots = log.turns.some(({ events }) =>
        events.some((event) => event.type === 'shot' && event.bot === 'A'),
      );
      const own = shoots ? {} : { traces: { A: { ...traces.A, turns } }, script };
      await show(page, { log, ...own, isHidden: true }, { view, isSteady: true });
      await expect(page.getByRole('alert')).toHaveCount(0);
      await expect(page.locator('pre')).toHaveCount(shoots ? 0 : 1);
      await goTo(page, LAST - 1);
      await button(page, 'Play').click();
      const pages = [await everything(page)];
      for (let step = 0; step < count; step += 1) {
        await page.clock.runFor(32);
        pages.push(await everything(page));
      }
      await expect(counter(page)).toHaveText(`Turn ${LAST}`);
      await expect(button(page, 'Step forward')).not.toHaveAttribute('aria-disabled', 'true');
      await expect(result(page)).toBeVisible();
      return pages;
    };
    const more = [...waits(5), lose];
    const won: End = { winner: 'A', reason: 'destroyed' };
    const lost: End = { winner: 'B', reason: 'destroyed' };
    for (const [name, last, other, end, count] of [
      // The same all through the turn, which takes 800 ms.
      ['a hit', hurt, hurt, won, 23],
      ['two hits', bothHurt, bothHurt, won, 23],
      ['nothing', wait, wait, lost, 23],
      // The same until the shot lands, after 240 ms.
      ['the end of the player’s bot', lose, hurt, lost, 6],
      ['the end of both bots', bothDie, bothHurt, lost, 6],
    ] as const) {
      const short = await watch(match([last], end), count);
      const long = await watch(match([other, ...more], lost), count);
      for (const [step, one] of short.entries()) {
        expect(one, `${name}, step ${step}`).toEqual(long[step]);
      }
    }
  });
}

test('“Step forward” during the last turn finishes it and tells the result', async ({ page }) => {
  const { log, heading: said } = futures['a win'] ?? { log: null, heading: '' };
  await show(page, { log, isHidden: true });
  await goTo(page, 9);
  await button(page, 'Play').click();
  await page.clock.runFor(100);
  await button(page, 'Step forward').click();
  await expect(heading(page)).toHaveText(said);
  await expect(counter(page)).toHaveText('Turn 10 of 10');
  await expect(button(page, 'Step forward')).toHaveAttribute('aria-disabled', 'true');
});

const TELLING =
  /beat|lost|drew|draw|\bwon\b|destroyed|limit|(more|less|equal) energy| of \d+ ?turns?|Turn \d+ of/;

for (const [name, { log, heading: said }] of ends) {
  test(`nothing tells of ${name} until the last turn has been played`, async ({ page }) => {
    const last = log.turns.length;
    for (const view of VIEWS) {
      await show(page, { log, isHidden: true }, { view });
      await expect(heading(page)).toHaveText('Hunter against Sentry');
      await goTo(page, last - 1);
      await expect(timeline(page)).toHaveAttribute('max', '200');
      await button(page, 'Play').click();
      const moments = await markers(page).count();
      const check = async () => {
        await expect(result(page)).toBeVisible();
        const { html, title } = await everything(page);
        const names = await page
          .locator('main *')
          .evaluateAll((all) =>
            all.flatMap((one) =>
              ['aria-label', 'aria-valuetext', 'title'].map((name) => one.getAttribute(name) ?? ''),
            ),
          );
        const text = await page.locator('main').evaluate((main) => main.textContent);
        expect(`${title} ${text} ${names.join(' ')}`).not.toMatch(TELLING);
        expect(html).not.toContain('Edit');
        await expect(markers(page)).toHaveCount(moments);
      };
      // Turn by turn it takes 800 ms, and 50 in a part that is played through quickly.
      const isQuick = (await page.getByText(ENDING).count()) > 0;
      for (const ms of isQuick ? [16, 16] : [16, 200, 200, 200, 100]) {
        await page.clock.runFor(ms);
        await check();
      }
      await expect(button(page, 'Pause')).toBeVisible();
      await page.clock.runFor(200);
      await expect(heading(page)).toHaveText(said);
      await expect(counter(page)).toHaveText(`Turn ${last} of ${last}`);
      await expect(timeline(page)).toHaveAttribute('max', String(last));
      await expect(timeline(page)).toHaveAttribute('aria-valuetext', `Turn ${last} of ${last}`);
      expect(await markers(page).count()).toBeGreaterThan(moments);
      await expect(result(page)).toHaveCount(0);
      await expect(spoken(page)).toHaveText(new RegExp(`^Turn ${last} of ${last}\\. .*(won|draw)`));
    }
  });
}

for (const view of VIEWS) {
  test(`a hit and a pickup are told when they can be seen, not when their turn begins, in the ${view}`, async ({
    page,
  }) => {
    const { log } = futures['a win'] ?? { log: null };
    await show(page, { log, isHidden: true }, { view });
    const account = part(page, 'account');
    await goTo(page, 2);
    await button(page, 'Play').click();
    await page.clock.runFor(100);
    await expect(counter(page)).toHaveText('Turn 3');
    await expect(account).toHaveText('');
    await expect(arena(page)).toHaveAccessibleName(/Sentry: .* health 3 of 3/);
    await expect(part(page, 'health-B')).toContainText('3/3');
    await expect(markers(page)).toHaveCount(0);
    await page.clock.runFor(200);
    await expect(account).toHaveText('You shot Sentry for 1 damage.');
    await expect(part(page, 'health-B')).toContainText('2/3');
    await page.clock.runFor(600);
    await expect(arena(page)).toHaveAccessibleName(/Sentry: .* health 2 of 3/);
    await expect(markers(page)).toHaveAccessibleName('Turn 3: You hit Sentry');
    await button(page, 'Pause').click();
    await button(page, 'Play').click();
    await page.clock.runFor(300);
    await expect(account).toHaveText('You moved east.');
    await page.clock.runFor(200);
    await expect(account).toContainText('You picked up energy');
  });
}

test('the script doesn’t tell that its bot is about to be destroyed', async ({ page }) => {
  const typed = 'loop { turn left turn right }';
  const { program } = parseScript(typed);
  if (!program) throw new Error('The script has errors.');
  const scripts = { A: program, B: builtInPrograms.charger };
  const { log, traces } = playMatch({ map: arena1, seed: '000004', scripts });
  const last = log.turns.length;
  const own = log.turns.at(-1)?.events.filter((event) => 'bot' in event && event.bot === 'A');
  expect(own?.map(({ type }) => type)).toEqual(['hit']);
  const script = { id: 'a', content: { type: 'text', text: typed } };
  await show(page, { log, traces: { A: traces.A }, script, isHidden: true });
  const action = page.locator('pre mark');
  await goTo(page, last - 1);
  await expect(action).toHaveCount(1);
  await button(page, 'Play').click();
  await page.clock.runFor(100);
  await expect(counter(page)).toHaveText(`Turn ${last}`);
  await expect(action).toHaveCount(1);
  // Now the hit is there, so the action never came.
  await page.clock.runFor(300);
  await expect(action).toHaveCount(0);
});

test('“Show result” tells all at once and stops nothing', async ({ page }) => {
  const { log, heading: said } = futures['a loss'] ?? { log: null, heading: '' };
  await show(page, { log, ...justRun });
  await page.clock.runFor(1000);
  await expect(counter(page)).toHaveText('Turn 2');
  await result(page).dblclick();
  await expect(heading(page)).toHaveText(said);
  await expect(counter(page)).toHaveText('Turn 2 of 39');
  await expect(timeline(page)).toHaveAttribute('max', '39');
  await expect(markers(page)).toHaveCount(3);
  // The second click of a double click did nothing more.
  await expect(button(page, 'Pause')).toBeVisible();
  await page.clock.runFor(1000);
  expect(await turnNow(page)).toBe(3);
  await fromStart(page).click();
  await page.clock.runFor(100);
  await expect(counter(page)).toHaveText('Turn 1 of 39');
});

test('it plays by itself, and every control works while the result is hidden', async ({ page }) => {
  const { log } = futures['a loss'] ?? { log: null };
  await show(page, { log, ...justRun });
  await expect(counter(page)).toHaveText('Start');
  await page.clock.runFor(100);
  await expect(counter(page)).toHaveText('Turn 1');
  await button(page, 'Pause').click();
  await page.clock.runFor(3000);
  await expect(counter(page)).toHaveText('Turn 1');
  await expect(spoken(page)).toHaveText('Turn 1. You turned to face north.');
  await button(page, 'Step forward').click();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(counter(page)).toHaveText('Turn 4');
  await expect(markers(page)).toHaveCount(1);
  await button(page, 'Step back').click();
  await expect(counter(page)).toHaveText('Turn 3');
  await page.keyboard.press('Home');
  await expect(counter(page)).toHaveText('Start');
  // What has been shown isn't hidden again.
  await expect(markers(page)).toHaveCount(1);
  await page.keyboard.press('Space');
  await expect(button(page, 'Pause')).toBeVisible();

  // The timeline is as long as a match can be, and shows only what the player goes to.
  const { x, y, width, height } = await boxOf(timeline(page));
  const place = (turn: number, of = 200) => x + 9 + (turn / of) * (width - 18);
  await page.mouse.move(place(1), y + height / 2);
  await page.mouse.down();
  await page.mouse.move(place(20), y + height / 2, { steps: 5 });
  expect(await turnNow(page)).toBe(20);
  await expect(markers(page)).toHaveCount(2);
  await expect(result(page)).toBeVisible();
  // Past the end, the thumb waits there, and the timeline changes when the player lets go.
  await page.mouse.move(place(100), y + height / 2, { steps: 5 });
  await expect(heading(page)).toHaveText(/^You lost/);
  await expect(counter(page)).toHaveText('Turn 39 of 39');
  await expect(timeline(page)).toHaveAttribute('max', '200');
  await page.mouse.move(place(101), y + height / 2);
  await expect(counter(page)).toHaveText('Turn 39 of 39');
  await page.mouse.up();
  await expect(timeline(page)).toHaveAttribute('max', '39');
  await page.mouse.click(place(13, 39), y + height / 2);
  await expect(counter(page)).toHaveText('Turn 13 of 39');
});

test('End goes to the end and tells it, and a player who acts first isn’t overruled', async ({
  page,
}) => {
  const { log, heading: said } = futures['a loss'] ?? { log: null, heading: '' };
  await show(page, { log, ...justRun });
  // Before the first frame.
  await page.keyboard.press('ArrowRight');
  await page.clock.runFor(2000);
  await expect(counter(page)).toHaveText('Turn 1');
  await page.keyboard.press('End');
  await expect(heading(page)).toHaveText(said);
  await expect(counter(page)).toHaveText('Turn 39 of 39');
});

test('changing the view keeps the secret and goes on playing', async ({ page }) => {
  const { log } = futures['a loss'] ?? { log: null };
  await show(page, { log, ...justRun });
  await page.clock.runFor(1000);
  for (const view of ['3D arena', '2D grid']) {
    await button(page, view).click();
    await expect(heading(page)).toHaveText('Hunter against Sentry');
    await expect(button(page, 'Pause')).toBeVisible();
    await expect(counter(page)).toHaveText(/^Turn \d\s*$/);
  }
});

test('with reduced motion nothing starts by itself, and the result is hidden all the same', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { log } = futures['a loss'] ?? { log: null };
  await show(page, { log, ...justRun });
  await page.clock.runFor(3000);
  await expect(counter(page)).toHaveText('Start');
  await expect(button(page, 'Play')).toBeVisible();
  await expect(heading(page)).toHaveText('Hunter against Sentry');
  await expect(result(page)).toBeVisible();
  await button(page, 'Play').click();
  await page.clock.runFor(100);
  await expect(counter(page)).toHaveText('Turn 1');
});

test('a known match opens shortly before its first hit, and plays from the start too', async ({
  page,
}) => {
  const last = (count: number) =>
    log([...waits(count), hit(0)], { winner: 'A', reason: 'destroyed' });
  for (const [known, turn] of [
    [last(29), 26],
    [last(4), 1],
    [last(3), 0],
    [last(0), 0],
    [log(waits(40)), 0],
  ] as const) {
    for (const view of VIEWS) {
      const { length } = known.turns;
      await show(page, { log: known }, { view });
      await page.clock.runFor(1000);
      await expect(heading(page)).toHaveText(/^You (beat|drew with) Sentry on turn/);
      const all = length === 1 ? '1 turn' : `${length} turns`;
      await expect(counter(page)).toHaveText(
        turn ? `Turn ${turn} of ${length}` : `Start of ${all}`,
      );
      await expect(button(page, 'Play')).toBeVisible();
      await expect(markers(page)).toHaveCount(1);
      if (turn === 0) {
        // It's there already.
        await expect(fromStart(page)).toHaveCount(0);
        continue;
      }
      await fromStart(page).click();
      await page.clock.runFor(100);
      await expect(counter(page)).toHaveText(`Turn 1 of ${length}`);
      await expect(button(page, 'Pause')).toBeVisible();
    }
  }
});

for (const view of VIEWS) {
  test(`quiet parts play quickly, up to a little before the next event, in the ${view}`, async ({
    page,
  }) => {
    const { log, traces } = everyEffect;
    const [first, second] = [log.turns[0], traces.A.turns[0]];
    if (!first || !second) throw new Error('There is no first turn.');
    // The first turn's scan and radar on each of 40 quiet turns, then a hit, and 40 more.
    const scans = testLog({ A: at(3, 6, 'east'), B: at(6, 6, 'west') }, [
      ...waits(40),
      { events: [{ type: 'hit', bot: 'B', health: 2 }] },
      ...waits(40),
    ]);
    const turns = scans.turns.map(({ turn }) => ({ turn, steps: second.steps }));
    const match = { log: scans, traces: { A: { ...traces.A, turns } }, isHidden: true };
    await show(page, match, { view });
    const sensors = async () => {
      if (view === '2D grid') return part(page, 'scan').count();
      const lit = await page.evaluate(() => window.replay.arena.read().drawn?.effects.lit.length);
      return Number((lit ?? 0) > 0);
    };
    /** How long the match takes from here to a turn, in steps of 25 ms. */
    const timeTo = async (turn: number) => {
      let ms = 0;
      while ((await turnNow(page)) < turn && ms < 60_000) {
        await page.clock.runFor(25);
        ms += 25;
      }
      return ms;
    };
    const near = (ms: number, expected: number) => {
      expect(Math.abs(ms - expected), `${ms} instead of ${expected}`).toBeLessThan(120);
    };
    await button(page, 'Play').click();
    near(await timeTo(4), 3 * 800);
    await expect(page.getByText(QUIET)).toBeVisible();
    // Only said, not read out, since it comes and goes.
    await expect(spoken(page)).toHaveText('');
    expect(await sensors()).toBe(0);
    near(await timeTo(38), 34 * 100);
    await expect(page.getByText(QUIET)).toHaveCount(0);
    await page.clock.runFor(300);
    expect(await sensors()).toBe(1);
    near(await timeTo(43), 5 * 800 - 300);
    await expect(page.getByText(ENDING).filter({ visible: true })).toHaveCount(2);
    await expect(spoken(page)).toHaveText(ENDING);
    await expect(heading(page)).toHaveText('Hunter against Sentry');
    // A pause shows all of the turn.
    await button(page, 'Pause').click();
    expect(await sensors()).toBe(1);
    await expect(page.getByText(ENDING)).toHaveCount(0);
    await button(page, 'Play').click();
    await page.clock.runFor(38 * 50 + 100);
    await expect(heading(page)).toHaveText(/^You drew/);
    await expect(page.getByText(ENDING)).toHaveCount(0);
  });
}

test('at a steady speed every turn takes as long, and the choice is kept', async ({ page }) => {
  const quiet = log(waits(60));
  await show(page, { log: quiet });
  await steady(page).check();
  // As after a click on any other control.
  await page.keyboard.press('Space');
  await page.clock.runFor(20 * 800 + 100);
  expect(await turnNow(page)).toBe(21);
  await expect(page.getByText(ENDING)).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('bot-arena:steady-speed'))).toBe('true');
  await steady(page).uncheck();
  await expect(page.getByText(ENDING).first()).toBeVisible();
  await page.clock.runFor(39 * 50 + 900);
  await expect(counter(page)).toHaveText('Turn 60 of 60');
  expect(await page.evaluate(() => localStorage.getItem('bot-arena:steady-speed'))).toBe('false');
});

for (const [width, height] of [
  [1440, 950],
  [1280, 720],
  [1000, 768],
  [390, 844],
] as const) {
  test(`a hidden match fits, and nothing moves for its notes, at ${width}x${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    // The site's header isn't made for phones yet.
    if (width < 500) await page.addStyleTag({ content: 'header { display: none !important }' });
    const long = log([hit(), ...waits(30), hit(1), ...waits(30)]);
    const wide = { names: { A: 'W'.repeat(40), B: 'M'.repeat(40) }, you: 'A' as const };
    for (const cast of [you, wide]) {
      await show(page, { log: long, cast, isHidden: true });
      const places = async () => {
        await page.evaluate(() => {
          scrollTo(0, 0);
        });
        expect(await layoutProblems(page)).toEqual([]);
        expect(await textSmallerThan(page, 15)).toEqual([]);
        if (width >= 1000) {
          expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(height);
        }
        return Promise.all([arena(page), timeline(page), button(page, 'Step back')].map(boxOf));
      };
      const before = await places();
      for (const [turn, note] of [
        [10, QUIET],
        [40, ENDING],
      ] as const) {
        await goTo(page, turn);
        await button(page, 'Play').click();
        await expect(page.getByText(note).first()).toBeVisible();
        expect(await places()).toEqual(before);
        await button(page, 'Pause').click();
      }
    }
  });
}
