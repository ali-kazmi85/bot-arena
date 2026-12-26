// The panel beside a replay: what happened, the script with what it did, and “Edit line N”.
import { expect, type Page } from '@playwright/test';
import { arena1, type Program } from '../../../packages/contracts/src/index.ts';
import { playMatch } from '../../../packages/engine/src/index.ts';
import { builtInBots, builtInPrograms, parseScript } from '../../../packages/script/src/index.ts';
import type { Content } from '../src/scripts/content.ts';
import {
  boxOf,
  colorsAt,
  distance,
  KEY,
  layoutProblems,
  textSmallerThan,
  watchLeaks,
} from './page.ts';
import {
  arena,
  button,
  expectTurn,
  goTo,
  part,
  showInGrid as show,
  test,
  timeline,
  type Shown,
} from './replayPage.ts';

const YELLOW = 'rgb(255, 225, 74)';
const BLUE = 'rgb(63, 224, 240)';

const blocks = (program: Program): Content => ({ type: 'blocks', program });
const text = (typed: string): Content => ({ type: 'text', text: typed });
const program = (content: Content) => {
  const read = content.type === 'text' ? parseScript(content.text).program : content.program;
  if (!read) throw new Error('The script has errors.');
  return read;
};

/** A real match of the player's script against Sentry. On turn 26, it's the design's for Hunter. */
function match(content: Content, seed = '000004') {
  const scripts = { A: program(content), B: builtInPrograms.sentry };
  const { log, traces } = playMatch({ map: arena1, seed, scripts });
  return {
    log,
    traces: { A: traces.A },
    script: { id: 'a', content },
    cast: { names: { A: 'Hunter', B: 'Sentry' }, you: 'A', builtIn: { B: 'sentry' } },
  } satisfies Partial<Shown>;
}
const hunter = match(blocks(builtInPrograms.hunter));

/** Stores a script as another tab would, so that the page notices. */
async function keep(page: Page, content: Content | null, name = 'Hunter') {
  const format = content && 'draft' in content ? 2 : 1;
  const data = content && JSON.stringify({ format, name, content });
  const other = await page.context().newPage();
  await other.goto('/fonts/barlow-OFL.txt');
  await other.evaluate(
    ([key, value]) => {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    },
    [`${KEY}a`, data] as const,
  );
  await other.close();
}

const account = (page: Page) => part(page, 'account');
const code = (page: Page) => page.getByRole('region', { name: /script this turn/ }).locator('pre');
const line = (page: Page, number: number) =>
  code(page)
    .locator('> span')
    .nth(number - 1);
const edit = (page: Page) => page.getByRole('link', { name: /^Edit (line|script)/ });
/** What the sensors returned, by line. */
const returned = (page: Page) =>
  code(page).evaluate((box) =>
    [...box.children].flatMap((row, index) => {
      const value = row.querySelector('[data-part=returned]')?.textContent;
      return value === undefined ? [] : [`${index + 1} ${value}`];
    }),
  );
/** Whether the words where the script stopped can be seen, with nothing over them. */
const isStopInView = (page: Page) =>
  code(page).evaluate((box) => {
    const words = box.querySelector('[data-part=stopped]')?.getBoundingClientRect();
    const area = box.getBoundingClientRect();
    if (!words) return null;
    const down = words.top >= area.top && words.bottom <= area.bottom;
    return down && words.left >= area.left && Math.min(words.right, words.left + 60) <= area.right;
  });

test('shows the design’s turn: what happened, in order, and the action in yellow', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 950 });
  await keep(page, hunter.script.content);
  await show(page, hunter);
  await goTo(page, 26);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('You lost to Sentry on turn 27');
  await expect(page.getByText('Practice match, seed 000004')).toBeVisible();
  await expect(account(page).locator('p')).toHaveText([
    'Sentry shot you for 1 damage.',
    'You tried to move, but Sentry was in the way. The turn was wasted.',
  ]);
  const colors = await account(page)
    .locator('p > :first-child')
    .evaluateAll((names) => names.map((name) => getComputedStyle(name).color));
  expect(colors).toEqual(['rgb(255, 126, 170)', YELLOW]);
  await expect(page.getByRole('list', { name: 'Health' }).getByRole('listitem')).toHaveText([
    'Hunter you1/3',
    'Sentry built-in3/3',
  ]);

  // The whole of line 6, from side to side, and no other line.
  await expect(line(page, 6)).toHaveText('move');
  const box = await boxOf(code(page));
  const rows = await Promise.all([5, 6, 7].map(async (n) => boxOf(line(page, n))));
  const points = rows.flatMap(({ y }) => [
    [box.x + 3, y + 2] as const,
    [box.right - 20, y + 2] as const,
  ]);
  const drawn = await colorsAt(page, points);
  expect(drawn.map((color) => distance(color, YELLOW) < 4)).toEqual([
    false,
    false,
    true,
    true,
    false,
    false,
  ]);
  await expect(edit(page)).toHaveText('Edit line 6');
});

test('each sensor line shows in blue what it returned, beside its words', async ({ page }) => {
  await show(page, hunter);
  await goTo(page, 5);
  expect(await returned(page)).toEqual(['2 empty', '4 empty', '7 behind', '9 behind', '11 behind']);
  for (const number of [2, 4, 7, 9, 11]) {
    const value = line(page, number).locator('[data-part=returned]');
    await expect(value).toHaveCSS('color', BLUE);
    // It covers none of the condition, not even on the longest line.
    const words = line(page, number).locator('> span').first();
    expect((await boxOf(words)).right).toBeLessThanOrEqual((await boxOf(value)).x);
  }
  await expect(line(page, 12)).toHaveCSS('background-color', YELLOW);
  // On the next turn, they are gone.
  await goTo(page, 26);
  expect(await returned(page)).toEqual([]);
});

test('an idle turn says why, and colors no line yellow', async ({ page }) => {
  const spin = match(text('move\nloop {\n  if scan is enemy {\n    shoot\n  }\n}'));
  await show(page, spin);
  await goTo(page, 2);
  await expect(account(page)).toContainText(
    'Your script ran 100 instructions without reaching an action, so you did nothing.',
  );
  // It ran 33 times, and says it once.
  expect(await returned(page)).toHaveLength(1);
  await expect(code(page).locator('mark')).toHaveCount(0);

  await show(page, match(text('move')));
  await goTo(page, 2);
  await expect(account(page)).toContainText('Your script had ended, so you did nothing.');
  await expect(code(page).locator('mark')).toHaveCount(0);
  await goTo(page, 1);
  await expect(code(page).locator('mark')).toHaveText('move');
});

test('on the last turn, the account, the health and the yellow line agree', async ({ page }) => {
  await show(page, hunter);
  await goTo(page, 27);
  await expect(account(page).locator('p')).toHaveText([
    'Sentry shot you for 1 damage.',
    'You shot Sentry for 1 damage.',
    'You were destroyed, so Sentry won.',
  ]);
  await expect(part(page, 'health-A')).toContainText('0/3');
  await expect(part(page, 'health-B')).toContainText('2/3');
  await expect(line(page, 3)).toHaveCSS('background-color', YELLOW);

  // Here the bot was destroyed before the move or turn that its script chose.
  await show(page, match(blocks(builtInPrograms.hunter), '000006'));
  await goTo(page, 7);
  await expect(account(page).locator('p')).toHaveText([
    'Sentry shot you for 1 damage.',
    'You were destroyed, so Sentry won.',
  ]);
  await expect(part(page, 'stopped')).toHaveCount(1);
  await expect(code(page).locator('mark')).toHaveCount(0);
});

test('a bot wrongly marked as built-in shows nothing of what it did', async ({ page }) => {
  const rival = program(text('loop { if radar is ahead { shoot } else { turn right } }'));
  const scripts = { A: builtInPrograms.hunter, B: rival };
  const played = playMatch({ map: arena1, seed: '000004', scripts });
  const sensors = page.locator('[data-part=scan], [data-part=radar]');
  await show(page, { ...played, cast: { names: hunter.cast.names, builtIn: { B: 'sentry' } } });
  for (const turn of [0, 1, 2, 3, played.log.turns.length]) {
    await goTo(page, turn);
    await expect(sensors).toHaveCount(0);
    await expect(page.locator('main')).not.toContainText(/sensor|script|radar/i);
    await expect(page.getByRole('alert')).toHaveCount(0);
  }
  // The player's own are drawn, so the ones above would have been found.
  await show(page, hunter);
  await goTo(page, 5);
  await expect(sensors).not.toHaveCount(0);
});

test('nothing shows another player’s script, even if it was passed in', async ({ page }) => {
  const errors = watchLeaks(page, []);
  const secret = text('loop 99 { }\nmove\nturn left');
  const { log, traces } = playMatch({
    map: arena1,
    seed: '000004',
    scripts: { A: program(secret), B: builtInPrograms.hunter },
  });
  const given = { log, traces, script: { id: 'a', content: secret } };
  const names = { A: 'Rival', B: 'Hunter' };
  const casts: Shown['cast'][] = [{ names }, { names, builtIn: { B: 'hunter' } }];
  for (const cast of casts) {
    await show(page, { ...given, cast });
    for (const turn of [0, 1, 2]) {
      await goTo(page, turn);
      const html = await page.locator('body > div').innerHTML();
      expect(html).not.toMatch(/loop 99|“|hidden from|private/i);
      await expect(page.getByRole('alert')).toHaveCount(0);
      await expect(edit(page)).toHaveCount(0);
    }
    await expect(page.locator('pre')).toHaveCount(cast.builtIn ? 1 : 0);
  }
  await expect(code(page)).toContainText('radar is behind');
  expect(errors).toEqual([]);
});

test.describe('with two scripts to see', () => {
  test.use({ hasTouch: true });
  const both = {
    ...hunter,
    traces: playMatch({
      map: arena1,
      seed: '000004',
      scripts: { A: builtInPrograms.hunter, B: builtInPrograms.sentry },
    }).traces,
  };

  test('one button changes between them, and the keys still work', async ({ page }) => {
    await show(page, both);
    await goTo(page, 26);
    const other = button(page, 'Show Sentry’s');
    const yours = button(page, 'Show yours');
    // Reached by keyboard, Space presses it and the focus stays. This comes first, because Chromium
    // can drop a key press in the first milliseconds after a tap.
    await other.focus();
    await page.keyboard.press('Space');
    await expect(yours).toBeFocused();
    await expect(button(page, 'Play')).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expectTurn(page, 27, 27);
    await page.keyboard.press('Space');
    await expect(other).toBeFocused();
    await goTo(page, 26);
    for (const press of ['click', 'tap'] as const) {
      await other[press]();
      await expect(page.getByRole('heading', { name: 'Sentry’s script this turn' })).toBeVisible();
      await expect(code(page).locator('mark')).toHaveText('shoot');
      // Nobody has a copy of it to edit.
      await expect(edit(page)).toHaveCount(0);
      await page.keyboard.press('Space');
      await expect(button(page, 'Pause')).toBeVisible();
      await page.keyboard.press('ArrowLeft');
      await expect(button(page, 'Play')).toBeVisible();
      await expect(yours).toBeVisible();
      await goTo(page, 26);
      await yours[press]();
      await expect(code(page).locator('mark')).toHaveText('move');
    }
  });

  test('two built-in bots are called by name', async ({ page }) => {
    await show(page, {
      log: both.log,
      traces: both.traces,
      cast: { names: both.cast.names, builtIn: { A: 'hunter', B: 'sentry' } },
    });
    await goTo(page, 26);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Sentry beat Hunter on turn 27',
    );
    await expect(account(page)).not.toContainText(/you/i);
    expect((await code(page).textContent())?.trimEnd()).toBe(builtInBots[2].text);
    await button(page, 'Show Sentry’s').click();
    await button(page, 'Show Hunter’s').click();
    await expect(edit(page)).toHaveCount(0);
  });
});

/** Hunter's script inside enough others that its text is as long as it can be. */
const longest = text(
  `${'\n'.repeat(4000)}turn right\n${'# x\n'.repeat(1400)}${builtInBots[2].text}`,
);

test('the line where the script stopped is in view, without moving the page or the focus', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await show(page, match(longest));
  await button(page, 'Step forward').focus();
  // Line 4001, and then lines around 5410.
  for (let turn = 1; turn <= 12; turn += 1) {
    await page.keyboard.press('Enter');
    expect(await isStopInView(page), `turn ${turn}`).toBe(true);
  }
  await expect(button(page, 'Step forward')).toBeFocused();
  await goTo(page, 1);
  expect(await isStopInView(page)).toBe(true);
  await expect(line(page, 4001)).toHaveCSS('background-color', YELLOW);

  // On a phone the script is far below, and stepping must not scroll there.
  await page.setViewportSize({ width: 390, height: 740 });
  await button(page, 'Step forward').focus();
  const top = await page.evaluate(() => scrollY);
  await page.keyboard.press('Enter');
  expect(await isStopInView(page)).toBe(true);
  expect(await page.evaluate(() => scrollY)).toBe(top);
});

test('in a script on one line, only the words of the action are yellow', async ({ page }) => {
  const spaces = ' '.repeat(3000);
  await show(
    page,
    match(text(`loop { if scan is wall { turn right move } else { ${spaces} move } }`)),
  );
  const seen = new Set<string>();
  for (let turn = 1; turn <= 12; turn += 1) {
    await goTo(page, turn);
    expect(await isStopInView(page), `turn ${turn}`).toBe(true);
    const words = code(page).locator('mark');
    await expect(words).toHaveCSS('background-color', YELLOW);
    await expect(line(page, 1)).not.toHaveCSS('background-color', YELLOW);
    seen.add(await words.innerText());
    // The value stays at the side of the box, wherever that has scrolled to.
    const value = line(page, 1).locator('[data-part=returned]');
    if (await value.count()) {
      const [box, blue] = [await boxOf(code(page)), await boxOf(value)];
      expect(blue.x).toBeGreaterThan(box.x);
      expect(blue.right).toBeLessThanOrEqual(box.right);
    }
  }
  expect([...seen].sort()).toEqual(['move', 'turn right']);
});

for (const [width, height] of [
  [1440, 950],
  [1280, 720],
  [1000, 768],
  [390, 740],
] as const) {
  test(`nothing moves from turn to turn, and it all fits, at ${width}x${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    // The site's header isn't made for phones yet.
    if (width < 500) await page.addStyleTag({ content: 'header { display: none !important }' });
    await keep(page, hunter.script.content);
    const names = { A: 'W'.repeat(40), B: 'A bot whose name is as long as allowed..' };
    for (const cast of [hunter.cast, { ...hunter.cast, names }]) {
      await show(page, { ...hunter, cast });
      await page.evaluate(() => document.fonts.ready);
      const places = () =>
        page.evaluate(() => {
          scrollTo(0, 0);
          const things = document.querySelectorAll('h1, h2, [role=img], pre, main button, main a');
          return [...things]
            .filter((thing) => !thing.closest('[aria-label="Key moments"]'))
            .map((thing) => {
              const { x, y, bottom } = thing.getBoundingClientRect();
              return [thing.tagName, x, y, bottom].join(' ');
            });
        });
      const start = await places();
      expect(start.length).toBeGreaterThan(8);
      for (let turn = 1; turn <= 27; turn += 1) {
        await goTo(page, turn);
        expect(await places(), `turn ${turn}`).toEqual(start);
      }
      expect(await layoutProblems(page)).toEqual([]);
      expect(await textSmallerThan(page, 15)).toEqual([]);
      if (width < 1000) continue;
      expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(height);
    }
    // As big as it was without the panel (#21).
    if (width === 1280) expect((await boxOf(arena(page))).width).toBeGreaterThanOrEqual(339);
  });
}

/** Hunter against Charger, which goes on to the last turn there can be. */
const whole = (() => {
  const scripts = { A: builtInPrograms.hunter, B: builtInPrograms.charger };
  return playMatch({ map: arena1, seed: '000000', scripts });
})();
/** The same with this end, which takes more words to tell. */
function endedBy(winner: 'A' | 'B') {
  const reason = 'turn-limit-energy' as const;
  const { log } = whole;
  const turns = log.turns.map((turn) => ({
    ...turn,
    events: turn.events.map((event) =>
      event.type === 'match-end' ? { ...event, winner, reason } : event,
    ),
  }));
  return { ...log, logVersion: 2 as const, turns, result: { ...log.result, winner, reason } };
}

for (const [width, height] of [
  [1440, 1000],
  [1280, 800],
  [390, 844],
] as const) {
  test(`the script and “Edit line” stay in place when the result appears, at ${width}x${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await keep(page, hunter.script.content);
    for (const [log, told] of [
      [whole.log, 'You drew with Charger on turn 200'],
      [endedBy('A'), 'You beat Charger on turn 200, with more energy'],
      [endedBy('B'), 'You lost to Charger on turn 200, with less energy'],
    ] as const) {
      for (const way of ['Show result', 'the last turn'] as const) {
        await show(page, {
          log,
          traces: { A: whole.traces.A },
          script: hunter.script,
          cast: { names: { A: 'Hunter', B: 'Charger' }, you: 'A', builtIn: { B: 'charger' } },
          isHidden: true,
        });
        const places = async () => {
          await page.evaluate(() => {
            scrollTo(0, 0);
          });
          const title = page.getByRole('heading', { name: 'Your script this turn' });
          return Promise.all([title, code(page), edit(page), arena(page)].map(boxOf));
        };
        const heading = page.getByRole('heading', { level: 1 });
        await goTo(page, 199);
        await expect(heading).toHaveText('Hunter against Charger');
        const before = await places();
        if (way === 'Show result') await button(page, way).click();
        else {
          await button(page, 'Play').click();
          await page.clock.runFor(1500);
        }
        await expect(heading).toHaveText(told);
        expect(await places(), `${told}, ${way}`).toEqual(before);
        expect(await layoutProblems(page)).toEqual([]);
      }
    }
  });
}

test('while it plays, the panel follows, and a screen reader hears only where it stops', async ({
  page,
}) => {
  await show(page, hunter);
  await page.evaluate(() => {
    const spoken: string[] = [];
    Object.assign(window, { spoken });
    const status = document.querySelector('main [role=status]');
    if (!status) throw new Error('Nothing is read out.');
    new MutationObserver(() => {
      if (status.textContent) spoken.push(status.textContent);
    }).observe(status, { childList: true, characterData: true, subtree: true });
  });
  const spoken = () =>
    page.evaluate(() => (window as unknown as { spoken: string[] }).spoken.splice(0));
  await expect(page.locator('main [aria-live]')).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Speed' }).selectOption('4x');
  await button(page, 'Play').click();
  for (let turn = 1; turn <= 5; turn += 1) {
    await page.clock.runFor(turn === 1 ? 100 : 200);
    await expect(page.getByRole('heading', { level: 2 }).first()).toHaveText(`Turn ${turn}`);
  }
  expect(await returned(page)).toHaveLength(5);
  expect(await spoken()).toEqual([]);
  await button(page, 'Pause').click();
  const turn5 = 'Turn 5 of 27. You turned to face east. Sentry turned to face south.';
  expect(await spoken()).toEqual([turn5]);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowLeft');
  expect(await spoken()).toEqual([expect.stringMatching(/^Turn 6 of 27\. /), turn5]);
  await page.keyboard.press('Space');
  await page.clock.runFor(10_000);
  await expectTurn(page, 27, 27);
  expect(await spoken()).toEqual([expect.stringMatching(/^Turn 27 of 27\. .* so Sentry won\.$/)]);
});

test('the health changes when the hit is drawn, not before', async ({ page }) => {
  await show(page, hunter);
  await goTo(page, 25);
  const before = await part(page, 'health-A').innerText();
  await page.keyboard.press('Space');
  await page.clock.runFor(100);
  await expectTurn(page, 26, 27);
  expect(await part(page, 'health-A').innerText()).toBe(before);
  await page.clock.runFor(400);
  await expectTurn(page, 26, 27);
  await expect(part(page, 'health-A')).toContainText('1/3');
});

test('names and scripts are shown as text', async ({ page }) => {
  const html = '<img src=x onerror="document.title=1">';
  const evil = match(text(`# ${html}\nmove`));
  await show(page, { ...evil, cast: { ...evil.cast, names: { A: html, B: html } } });
  await goTo(page, 1);
  await expect(line(page, 1)).toHaveText(`# ${html}`);
  await expect(account(page)).toContainText(html);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(html);
  await expect(page.locator('main img')).toHaveCount(0);
  await expect(page).toHaveTitle('Test');
});

test('a match without a trace, or with a script that doesn’t fit, has no script panel', async ({
  page,
}) => {
  await show(page, { ...hunter, traces: {} });
  await goTo(page, 26);
  await expect(account(page)).toContainText('Sentry shot you');
  await expect(page.locator('pre')).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await show(page, { ...hunter, script: { id: 'a', content: text('move') } });
  await expect(page.locator('pre')).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveText(/script doesn’t fit this match/);
});

test.describe('“Edit line N”', () => {
  // The editors draw themselves with timers.
  test.beforeEach(({ page }) => page.clock.resume());

  const notice = (page: Page) => page.getByText(/has changed since the match/);
  const editor = (page: Page) => page.getByRole('textbox', { name: 'Script' });
  /** The line and column of the cursor, if it can be seen. */
  const cursor = (page: Page) =>
    editor(page).evaluate((element) => {
      const selection = getSelection();
      const range = selection?.rangeCount ? selection.getRangeAt(0) : undefined;
      const node = range?.startContainer;
      const row = (node instanceof Element ? node : node?.parentElement)?.closest('.cm-line');
      const area = document.querySelector('.cm-scroller')?.getBoundingClientRect();
      const drawn = range?.getBoundingClientRect();
      // On an empty line, only the line has a place.
      const place = drawn?.height ? drawn : row?.getBoundingClientRect();
      if (!row || !area || !place || document.activeElement !== element) return null;
      if (place.top < area.top || place.bottom > area.bottom) return 'out of view';
      const numbers = [...document.querySelectorAll('.cm-lineNumbers .cm-gutterElement')];
      const middle = place.top + place.height / 2;
      const number = numbers.find((item) => {
        const { top, bottom, height } = item.getBoundingClientRect();
        return height > 0 && top <= middle && middle < bottom;
      });
      const before = document.createRange();
      before.setStart(row, 0);
      before.setEnd(range?.startContainer ?? row, range?.startOffset ?? 0);
      return `${number?.textContent}:${before.toString().length + 1}`;
    });
  const selected = (page: Page) => page.locator('.blocklyDraggable.blocklySelected');

  // Turn 1 stops at line 4001, far out of view.
  const typed = match(longest);

  test('opens a text script with the cursor on that line', async ({ page }) => {
    await keep(page, typed.script.content);
    await show(page, typed);
    await goTo(page, 1);
    await edit(page).click();
    await expect(page).toHaveURL('/workshop?script=a');
    await expect.poll(() => cursor(page)).toBe('4001:1');
    await expect(notice(page)).toHaveCount(0);
    // Opening it changed nothing.
    const kept = await page.evaluate((key) => localStorage.getItem(key), `${KEY}a`);
    expect(JSON.parse(kept ?? '')).toMatchObject({ content: typed.script.content });

    // Back leads to the replay. By keyboard, and with a node inside a line.
    await page.goBack();
    await expect(timeline(page)).toBeVisible();
    await goTo(page, 5);
    const label = await edit(page).innerText();
    await edit(page).focus();
    await page.keyboard.press('Enter');
    const number = /\d+/.exec(label)?.[0];
    await expect.poll(() => cursor(page)).toMatch(new RegExp(`^${number}:\\d$`));
  });

  test('says if the script has changed, and what the line was', async ({ page }) => {
    const said =
      'This script has changed since the match. In the match, line 4001 was “turn right”.';
    await keep(page, typed.script.content);
    await show(page, typed);
    await goTo(page, 1);
    const changes: [Content, string][] = [
      // It still has a line 4001, then it doesn't, and then it has errors.
      [text(`${longest.type === 'text' ? longest.text : ''}\nmove`), '4001:1'],
      [text('move\nshoot'), '2:1'],
      [text('mvoe'), '1:1'],
      [text(''), '1:1'],
    ];
    for (const [content, place] of changes) {
      // In another tab, while the replay is open.
      await keep(page, content);
      await edit(page).click();
      await expect(notice(page)).toHaveText(said);
      await expect.poll(() => cursor(page)).toBe(place);
      await page.goBack();
      await expect(timeline(page)).toBeVisible();
      await goTo(page, 1);
    }
  });

  test('opens a renamed script without a word', async ({ page }) => {
    await keep(page, hunter.script.content, 'Another name');
    await show(page, hunter);
    await goTo(page, 26);
    await edit(page).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Another name');
    await expect(selected(page)).toHaveCount(1);
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('isn’t there for a script that is gone', async ({ page }) => {
    await show(page, hunter);
    await goTo(page, 26);
    const gone = page.getByText('This script is no longer in this browser, so it can’t be edited.');
    await expect(gone).toBeVisible();
    await expect(edit(page)).toHaveCount(0);
    await keep(page, hunter.script.content);
    await expect(edit(page)).toBeVisible();
    // Deleted in another tab, this one still has it, and the workshop offers to save it again.
    await keep(page, null);
    await edit(page).click();
    await expect(button(page, 'Save it again')).toBeVisible();
    await expect(selected(page)).toHaveCount(1);
  });

  test('opens the script itself when no line ran', async ({ page }) => {
    await keep(page, hunter.script.content);
    await show(page, hunter);
    await expect(edit(page)).toHaveText('Edit script');
    await edit(page).click();
    await expect(page.locator('.blocklyDraggable').first()).toBeVisible();
    await expect(selected(page)).toHaveCount(0);
  });

  test('selects the block of that line, also far out of view', async ({ page }) => {
    const moves = Array.from({ length: 150 }, () => 'turn left\nmove').join('\n');
    const long = match(blocks(program(text(moves))));
    await keep(page, long.script.content);
    await show(page, long);
    await goTo(page, 160);
    await expect(edit(page)).toHaveText('Edit line 160');
    await edit(page).click();
    await expect(selected(page)).toHaveCount(1);
    // Without the blocks below it, which are inside it.
    await expect(selected(page).locator('> .blocklyPath').first()).toBeInViewport({ ratio: 0.9 });
    // Each block is drawn inside the one above it.
    const above = await selected(page).evaluate((block) => {
      let count = 0;
      for (let up = block.parentElement; up; up = up.parentElement) {
        if (up.matches('.blocklyDraggable')) count += 1;
      }
      return count;
    });
    expect(above).toBe(159);
    await expect(notice(page)).toHaveCount(0);
  });

  test('selects a condition, and copes with a block that is gone', async ({ page }) => {
    const spin = match(blocks(program(text('loop {\n  if scan is enemy {\n    shoot\n  }\n}'))));
    await keep(page, spin.script.content);
    await show(page, spin);
    await goTo(page, 1);
    await expect(edit(page)).toHaveText('Edit line 2');
    await edit(page).click();
    await expect(selected(page)).toHaveClass(/\bscan\b/);
    await expect(notice(page)).toHaveCount(0);

    // Unfinished now, with a loose block beside the same script.
    const read = program(spin.script.content).body;
    const pieces = [
      { x: 36, y: 28, body: read },
      { x: 400, y: 28, body: [{ type: 'move' }] },
    ];
    const back = async () => {
      await page.goBack();
      await expect(timeline(page)).toBeVisible();
      await goTo(page, 1);
    };
    await back();
    await keep(page, { ...blocks(program(text(''))), draft: { version: 1, pieces } } as Content);
    await edit(page).click();
    await expect(notice(page)).toHaveText(/line 2 was “if scan is enemy {”/);
    await expect(selected(page)).toHaveClass(/\bscan\b/);

    await back();
    await keep(page, blocks(program(text(''))));
    await edit(page).click();
    await expect(notice(page)).toBeVisible();
    await expect(page.getByText('Drag blocks here to build your bot.')).toBeVisible();
    await expect(selected(page)).toHaveCount(0);
  });

  test('another tab’s change doesn’t move the player back to the line', async ({ page }) => {
    await keep(page, typed.script.content);
    await show(page, typed);
    await goTo(page, 1);
    await edit(page).click();
    await expect.poll(() => cursor(page)).toBe('4001:1');
    await keep(page, text('move\nshoot'));
    await expect(editor(page)).toHaveText(/moveshoot/);
    expect(await cursor(page)).toBeNull();
  });
});

test('the script and its edits go nowhere but this browser', async ({ page }) => {
  await keep(page, hunter.script.content);
  const leaks = watchLeaks(page, []);
  await show(page, hunter);
  await goTo(page, 26);
  await page.clock.resume();
  await edit(page).click();
  await expect(page.locator('.blocklySelected')).toHaveCount(1);
  expect(leaks).toEqual([]);
});
