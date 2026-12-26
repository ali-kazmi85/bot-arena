// The sound effects of replays. Most tests put a stand-in for Web Audio into the page and look at
// what is played, on a clock that only they move. A few use the browser's own audio, which is muted.
import { expect, type Page } from '@playwright/test';
import { createFakeAudio, type FakeAudio } from '../src/replay/sound/fakeAudio.ts';
import type { SoundName } from '../src/replay/sound/cues.ts';
import { RECIPES } from '../src/replay/sound/recipes.ts';
import { render, SAMPLE_RATE } from '../src/replay/sound/synth.ts';
import { matchFixtures } from '../../../packages/contracts/fixtures/index.ts';
import type { EventLog } from '../../../packages/contracts/src/index.ts';
import { at, testLog, type TestTurn } from '../src/replay/testMatch.ts';
import { boxOf, layoutProblems, stored, textSmallerThan } from './page.ts';
import {
  arena,
  button,
  everyEffect,
  expectTurn,
  goTo,
  names,
  show,
  showInGrid,
  test,
  timeline,
} from './replayPage.ts';

declare global {
  interface Window {
    audio: FakeAudio;
  }
}

const sound = (page: Page) => page.getByRole('switch', { name: 'Sound', exact: true });
const volume = (page: Page) => page.getByRole('slider', { name: 'Volume' });
const note = (page: Page) => page.getByRole('main').getByRole('alert');
const speed = (page: Page) => page.getByRole('combobox', { name: 'Speed' });

const STAND_IN = `window.audio = (${createFakeAudio.toString()})(() => performance.now());
window.AudioContext = window.audio.AudioContext;`;
const nameOf = new Map(
  Object.entries(RECIPES).map(([name, recipe]) => [render(recipe).length, name as SoundName]),
);
const toNames = (lengths: number[]) => lengths.map((length) => nameOf.get(length));
/** Every sound so far, by name. */
const played = async (page: Page) =>
  toNames(await page.evaluate(() => window.audio.played.map(({ length }) => length)));
const heardNow = async (page: Page) => toNames(await page.evaluate(() => window.audio.heard()));
const contexts = (page: Page) =>
  page.evaluate(() => ({ made: window.audio.made, open: window.audio.open }));

/** A win by bot A, with every kind of effect before it. */
const win: EventLog = {
  ...everyEffect.log,
  turns: everyEffect.log.turns.map((turn) => ({
    ...turn,
    events: turn.events.map((event) =>
      event.type === 'match-end' ? { ...event, winner: 'A', reason: 'destroyed' } : event,
    ),
  })),
  result: { ...everyEffect.log.result, winner: 'A', reason: 'destroyed' },
};
const you = { names, you: 'A' as const };

test.describe('with a stand-in for Web Audio', () => {
  test.beforeEach(async ({ page, replayPage }) => {
    expect(replayPage).toBeUndefined();
    await page.evaluate(STAND_IN);
  });

  test('the parts that play quickly are silent, and what comes after them isn’t', async ({
    page,
  }) => {
    // A shot and a wall on every turn, but only one that hits.
    const busy = (hits: boolean): TestTurn => ({
      events: [
        { type: 'shot', bot: 'A', x: 6, y: 5 },
        ...(hits ? [{ type: 'hit', bot: 'B', health: 2 } as const] : []),
        { type: 'move-failed', bot: 'B', reason: 'wall' },
      ],
    });
    const turns = Array.from({ length: 60 }, (_, index) => busy(index === 29));
    const log = testLog({ A: at(3, 5, 'east'), B: at(6, 5, 'west') }, turns);
    await page.evaluate(
      (shown) => {
        window.replay.show(shown, '2D grid', false);
      },
      { log, cast: you, kind: 'practice' as const, isHidden: true },
    );
    await sound(page).click();
    await button(page, 'Play').click();
    const byTurn = new Map<number, number>();
    let count = 0;
    while (await button(page, 'Pause').isVisible()) {
      await page.clock.runFor(16);
      const { length } = await played(page);
      const turn = Number(await timeline(page).inputValue());
      if (length > count) byTurn.set(turn, (byTurn.get(turn) ?? 0) + length - count);
      count = length;
      // Never more than one turn's sounds together.
      expect((await heardNow(page)).length).toBeLessThanOrEqual(3);
    }
    expect([...byTurn]).toEqual([
      ...[1, 2, 3].map((turn) => [turn, 2]),
      ...[27, 28, 29].map((turn) => [turn, 2]),
      ...[
        [30, 3],
        [31, 2],
        [60, 1],
      ],
    ]);
    expect((await played(page)).at(-1)).toBe('end');
  });

  for (const view of ['3D arena', '2D grid'] as const) {
    test(`each event is heard at the moment that it shows in the ${view}`, async ({ page }) => {
      await page.setViewportSize({ width: 700, height: 700 });
      await (view === '3D arena' ? show : showInGrid)(page, { log: win, cast: you });
      if (view === '3D arena') await expect(arena(page).locator('canvas')).toHaveCount(1);
      await sound(page).click();
      /** The effects that are drawn now, by their names in the log, and the turn. */
      const look = () =>
        page.evaluate((isGrid) => {
          const turn = document.querySelector<HTMLInputElement>('[aria-label=Turn]')?.value;
          const count = window.audio.played.length;
          const isPlaying = document.querySelector('section')?.textContent.includes('Pause');
          const { drawn } = window.replay.arena.read();
          const has = (part: string) => document.querySelector(`[data-part=${part}]`) !== null;
          const beam = document.querySelector<SVGGraphicsElement>('[data-part=shot]')?.getBBox();
          const effects = isGrid
            ? {
                shot: beam !== undefined && beam.width + beam.height > 0,
                hit: has('hit'),
                pickup: has('energy'),
                'move-failed': has('move-failed'),
              }
            : {
                shot: drawn?.effects.shots.some(
                  ({ from, to }) => from.x !== to.x || from.y !== to.y,
                ),
                hit: drawn?.effects.hits.length,
                pickup: drawn?.effects.energy.length,
                'move-failed': drawn?.effects.bars.length,
              };
          const shown = Object.entries(effects).flatMap(([name, is]) => (is ? [name] : []));
          return { turn, count, isPlaying, shown };
        }, view === '2D grid');

      await button(page, 'Play').click();
      /** The first look, one for each frame, at which something was heard or seen in its turn. */
      const [heard, seen] = [new Map<string, number>(), new Map<string, number>()];
      let count = 0;
      for (let frame = 0; ; frame += 1) {
        const { turn, shown, isPlaying } = await look();
        const all = await played(page);
        for (const name of all.slice(count)) {
          expect([...heard.keys()], 'heard twice').not.toContain(`${turn} ${name}`);
          heard.set(`${turn} ${name}`, frame);
        }
        ({ length: count } = all);
        for (const name of shown) {
          if (!seen.has(`${turn} ${name}`)) seen.set(`${turn} ${name}`, frame);
        }
        if (!isPlaying) {
          seen.set(`${turn} win`, frame);
          break;
        }
        await page.clock.runFor(16);
      }
      expect([...heard.keys()]).toEqual([
        ...['1 shot', '1 hit', '1 pickup', '2 move-failed'],
        ...['4 shot', '4 move-failed', '5 shot', '5 hit', '5 win'],
      ]);
      // A beam can begin, or a gem rise, too little to see in its first frame.
      for (const [name, frame] of heard) {
        const later = (seen.get(name) ?? NaN) - frame;
        expect([0, 1], `${name}: seen ${later} frames after it was heard`).toContain(later);
      }
      expect([...seen.keys()].sort()).toEqual([...heard.keys()].sort());
    });
  }

  test('is off for a new player, and then does nothing', async ({ page }) => {
    await show(page, { log: win, cast: you });
    await expect(sound(page)).toHaveAttribute('aria-checked', 'false');
    await expect(volume(page)).toHaveCount(0);
    await button(page, 'Play').click();
    await page.clock.runFor(6000);
    await expectTurn(page, 5, 5);
    expect(await contexts(page)).toEqual({ made: 0, open: 0 });
    expect(await stored(page)).toEqual({});
  });

  test('is silent while paused, dragged or jumping, and each of them ends a sound', async ({
    page,
  }) => {
    await show(page, { log: win, cast: you });
    await sound(page).click();
    for (const turn of [1, 2, 5, 4, 5]) await goTo(page, turn);
    for (const key of ['Home', 'ArrowRight', 'End', 'ArrowLeft', 'ArrowRight', 'Home']) {
      await page.keyboard.press(key);
    }
    await page.getByRole('list', { name: 'Key moments' }).getByRole('button').last().click();
    await page.clock.runFor(2000);
    expect(await played(page)).toEqual([]);

    const { x, y, width, height } = await boxOf(timeline(page));
    const ends: [string, () => Promise<void>][] = [
      ['Pause', () => button(page, 'Pause').click()],
      ['Space', () => page.keyboard.press('Space')],
      ['a step', () => button(page, 'Step forward').click()],
      ['the end', () => page.keyboard.press('End')],
      [
        'a marker',
        () => page.getByRole('list', { name: 'Key moments' }).getByRole('button').last().click(),
      ],
      [
        'dragging',
        async () => {
          await page.mouse.move(x + 20, y + height / 2);
          await page.mouse.down();
          await page.mouse.move(x + width - 12, y + height / 2, { steps: 5 });
        },
      ],
    ];
    for (const [name, end] of ends) {
      await goTo(page, 0);
      await button(page, 'Play').click();
      await page.clock.runFor(60);
      expect(await heardNow(page), name).toEqual(['shot']);
      const { length } = await played(page);
      await end();
      await page.clock.runFor(16);
      expect(await heardNow(page), name).toEqual([]);
      await page.clock.runFor(3000);
      expect(await played(page), name).toHaveLength(length);
      await page.mouse.up();
    }
  });

  test('the end isn’t given away, and playing again or stepping stops it', async ({ page }) => {
    await show(page, { log: win, cast: you });
    await sound(page).click();
    await goTo(page, 4);
    await button(page, 'Play').click();
    await page.clock.runFor(700);
    expect(await played(page)).toEqual(['shot', 'hit']);
    await page.clock.runFor(200);
    await expect(button(page, 'Play')).toBeVisible();
    expect(await heardNow(page)).toEqual(['win']);
    await button(page, 'Play').click();
    await page.clock.runFor(60);
    await expectTurn(page, 1, 5);
    expect(await heardNow(page)).toEqual(['shot']);
  });

  test('at 4x, on a match full of shots, there are never more than four at once', async ({
    page,
  }) => {
    const log = testLog(
      { A: at(3, 6, 'east'), B: at(6, 6, 'west') },
      Array.from({ length: 20 }, () => ({
        events: [
          { type: 'shot', bot: 'A', x: 6, y: 6 },
          { type: 'shot', bot: 'B', x: 3, y: 6 },
          { type: 'hit', bot: 'A', health: 2 },
          { type: 'hit', bot: 'B', health: 2 },
        ],
      })),
    );
    await showInGrid(page, { log, cast: you });
    await sound(page).click();
    await speed(page).selectOption('4x');
    await button(page, 'Play').click();
    // The speed changes in the middle of a sound, too.
    await page.clock.runFor(1000);
    await speed(page).selectOption('0.5x');
    await page.clock.runFor(100);
    await speed(page).selectOption('4x');
    await page.clock.runFor(6000);
    await expect(button(page, 'Play')).toBeVisible();
    expect(await played(page)).toHaveLength(41);
    expect(await page.evaluate(() => window.audio.atOnce())).toBeLessThanOrEqual(4);
  });

  test('sounds go on through a change from 3D to 2D and back, each once', async ({ page }) => {
    await page.setViewportSize({ width: 700, height: 700 });
    await show(page, { log: win, cast: you });
    await expect(arena(page).locator('canvas')).toHaveCount(1);
    await sound(page).click();
    await button(page, 'Play').click();
    for (const view of ['2D grid', '3D arena', '2D grid']) {
      await page.clock.runFor(800);
      await button(page, view).click();
    }
    await page.clock.runFor(4000);
    expect((await played(page)).toSorted()).toEqual(
      ['shot', 'hit', 'pickup', 'move-failed', 'move-failed', 'shot', 'shot', 'hit', 'win'].sort(),
    );
    expect((await contexts(page)).made).toBe(1);
  });

  test('with reduced motion, a turn’s sounds come as it shows, at its start', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await showInGrid(page, { log: win, cast: you });
    await sound(page).click();
    await button(page, 'Play').click();
    await page.clock.runFor(40);
    expect(await played(page)).toEqual(['shot', 'hit', 'pickup']);
    await page.clock.runFor(4100);
    expect((await played(page)).at(-1)).toBe('win');
  });

  test('closing a replay ends its sound, and the next one has the choice', async ({ page }) => {
    await page.evaluate(() => {
      // Nothing can be stored, so it has to be remembered without.
      Object.defineProperty(window, 'localStorage', {
        get: () => {
          throw new DOMException('Blocked', 'SecurityError');
        },
      });
    });
    await show(page, { log: win, cast: you });
    await sound(page).click();
    await volume(page).fill('30');
    await button(page, 'Play').click();
    await page.clock.runFor(60);
    expect(await heardNow(page)).toEqual(['shot']);
    await page.evaluate(() => {
      window.replay.close();
    });
    await page.clock.runFor(100);
    expect(await heardNow(page)).toEqual([]);
    expect(await contexts(page)).toEqual({ made: 1, open: 0 });
    await page.clock.runFor(3000);
    expect(await played(page)).toEqual(['shot']);

    await show(page, { log: win, cast: you });
    await expect(sound(page)).toHaveAttribute('aria-checked', 'true');
    await expect(volume(page)).toHaveValue('30');
    await button(page, 'Play').click();
    await page.clock.runFor(60);
    expect(await played(page)).toEqual(['shot', 'shot']);
    await expect(note(page)).toHaveCount(0);
  });

  test('if the browser holds sound back, the button says off, and pressing it helps', async ({
    page,
  }) => {
    await show(page, { log: win, cast: you });
    await sound(page).click();
    await page.evaluate(() => {
      window.replay.close();
      window.audio.isBlocked = true;
    });
    await show(page, { log: win, cast: you });
    // A replay that starts by itself.
    await button(page, 'Play').dispatchEvent('click');
    await page.clock.runFor(1100);
    await expect(note(page)).toHaveText(
      'The browser is holding back the sound. Press the sound button to hear it.',
    );
    await expect(sound(page)).toHaveAttribute('aria-checked', 'false');
    await expect(sound(page)).toHaveText('Sound off');
    expect(await played(page)).toEqual([]);
    await page.evaluate(() => {
      window.audio.isBlocked = false;
    });
    await sound(page).click();
    await expect(note(page)).toHaveCount(0);
    await expect(sound(page)).toHaveAttribute('aria-checked', 'true');
    await page.clock.runFor(4000);
    expect((await played(page)).at(-1)).toBe('win');
  });

  test('works by keyboard, and says what it is and how loud', async ({ page }) => {
    await show(page, { log: win, cast: you });
    await expect(sound(page)).toHaveAccessibleName('Sound');
    await sound(page).focus();
    // Both keys press it, off as well as on, and neither plays the match.
    for (const [key, state] of [
      ['Space', 'true'],
      ['Space', 'false'],
      ['Enter', 'true'],
      ['Enter', 'false'],
      ['Space', 'true'],
    ] as const) {
      await page.keyboard.press(key);
      await expect(sound(page)).toHaveAttribute('aria-checked', state);
      await expect(sound(page)).toBeFocused();
      await expect(button(page, 'Play')).toBeVisible();
    }
    await page.keyboard.press('Tab');
    await expect(volume(page)).toBeFocused();
    await expect(volume(page)).toHaveAttribute('aria-valuetext', '70%');
    // Its keys are its own, and move nothing else.
    for (const [key, value] of [
      ['ArrowLeft', '65'],
      ['ArrowDown', '60'],
      ['ArrowRight', '65'],
      ['ArrowUp', '70'],
      ['End', '100'],
      ['Home', '0'],
    ] as const) {
      await page.keyboard.press(key);
      await expect(volume(page)).toHaveValue(value);
    }
    await expectTurn(page, 0, 5);
    await expect(volume(page)).toHaveAttribute('aria-valuetext', '0%, silent');
    await expect(page.getByText('Sound is on, but its volume is 0.')).toBeVisible();
    // Space means nothing to a slider, so it still plays, and the arrows work everywhere else.
    await page.keyboard.press('Space');
    await expect(button(page, 'Pause')).toBeVisible();
    await page.keyboard.press('Space');
    await timeline(page).focus();
    await page.keyboard.press('End');
    await expectTurn(page, 5, 5);
    await expect(volume(page)).toHaveValue('0');
    // Turning it on again at 0 would do nothing, so it's back at a volume that can be heard.
    await sound(page).focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('Space');
    await expect(volume(page)).toHaveValue('70');
  });

  test('after the mouse was on the button or the volume, the keys are the replay’s', async ({
    page,
  }) => {
    await show(page, { log: win, cast: you });
    await sound(page).click();
    await page.keyboard.press('ArrowRight');
    await expectTurn(page, 1, 5);
    const { x, y, width, height } = await boxOf(volume(page));
    await page.mouse.click(x + width / 4, y + height / 2);
    const chosen = Number(await volume(page).inputValue());
    expect(chosen).toBeLessThan(40);
    expect(await page.evaluate(() => window.audio.volume)).toBeCloseTo((chosen / 100) ** 2);
    await page.keyboard.press('ArrowRight');
    await expectTurn(page, 2, 5);
    await expect(volume(page)).toHaveValue(String(chosen));
    await page.keyboard.press('Space');
    await expect(button(page, 'Pause')).toBeVisible();
    await expect(sound(page)).toHaveAttribute('aria-checked', 'true');
  });

  test('nothing is heard of scans, radar or scripts, whoever watches', async ({ page }) => {
    const listen = async (shown: Parameters<typeof show>[1]) => {
      await showInGrid(page, shown);
      if ((await sound(page).getAttribute('aria-checked')) === 'false') await sound(page).click();
      const { length } = await played(page);
      await speed(page).selectOption('4x');
      await button(page, 'Play').click();
      await page.clock.runFor(200 * 47 + 1000);
      await expect(button(page, 'Play')).toBeVisible();
      return (await played(page)).slice(length);
    };
    // The bots of this match use their sensors on many turns.
    const { log, traces } = matchFixtures['full-match'];
    const sensing = traces.A.turns.filter(({ steps }) => steps.some((step) => 'sensor' in step));
    expect(sensing.length).toBeGreaterThan(5);
    const stranger = await listen({ log, cast: { names } });
    // Even if the server had sent what isn't the viewer's.
    expect(await listen({ log, traces, cast: { names } })).toEqual(stranger);
    // One's own match has the same sounds, apart from the end.
    const own = await listen({ log, traces, cast: you });
    expect(own.slice(0, -1)).toEqual(stranger.slice(0, -1));
    const kinds = ['shot', 'hit', 'move-failed', 'pickup'];
    const events = log.turns.flatMap(({ events: all }) => [
      ...new Set(all.map(({ type }) => type).filter((type) => kinds.includes(type))),
    ]);
    expect(stranger.slice(0, -1).toSorted()).toEqual(events.toSorted());
  });

  test('closing a replay with sound leaves nothing running', async ({ page }) => {
    await page.evaluate(() => {
      const listeners = new Set<unknown>();
      Object.assign(window, { listeners });
      const add = document.addEventListener.bind(document);
      const remove = document.removeEventListener.bind(document);
      document.addEventListener = (type: string, listener: EventListener) => {
        if (type === 'visibilitychange') listeners.add(listener);
        add(type, listener);
      };
      document.removeEventListener = (type: string, listener: EventListener) => {
        listeners.delete(listener);
        remove(type, listener);
      };
    });
    const running = () =>
      page.evaluate(() => (window as unknown as { listeners: Set<unknown> }).listeners.size);
    await show(page, { log: win, cast: you });
    await sound(page).click();
    await button(page, 'Play').click();
    // The playback's own, and the one that ends sounds in a hidden tab.
    expect(await running()).toBe(2);
    await page.evaluate(() => {
      window.replay.close();
    });
    await expect.poll(running).toBe(0);
    await page.clock.runFor(100);
    expect(await contexts(page)).toEqual({ made: 1, open: 0 });
  });
});

for (const [width, height] of [
  [1440, 950],
  [1280, 720],
  [1000, 768],
  [390, 844],
] as const) {
  test(`the sound controls fit at ${width}x${height}, and nothing moves for them`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.evaluate(STAND_IN);
    // The site's header isn't made for phones yet.
    if (width < 500) await page.addStyleTag({ content: 'header { display: none !important }' });
    await show(page, { log: win, cast: you });
    const places = () =>
      page.evaluate(() => {
        scrollTo(0, 0);
        const things = document.querySelectorAll('[role=img], main button, select, [type=range]');
        return [...things]
          .filter((thing) => !thing.hasAttribute('data-replay-volume'))
          .map((thing) => {
            const { x, y, width: across, height: down } = thing.getBoundingClientRect();
            return [x, y, across, down].join(' ');
          });
      });
    const check = async (state: string) => {
      await page.evaluate(() => {
        scrollTo(0, 0);
      });
      expect(await layoutProblems(page), state).toEqual([]);
      expect(await textSmallerThan(page, 15), state).toEqual([]);
      if (width >= 1000) {
        expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(height);
      }
    };
    const off = await places();
    await check('off');
    await sound(page).click();
    await expect(volume(page)).toBeVisible();
    expect((await boxOf(volume(page))).width).toBeGreaterThan(45);
    expect(await places()).toEqual(off);
    await check('on');
    // Big enough for a finger, where there may be one.
    const size = await boxOf(sound(page));
    expect(size.height).toBeGreaterThanOrEqual(width < 1000 ? 44 : 28);
    // Each message takes the place of the line about key moments, and has its room.
    await volume(page).fill('0');
    await check('silent');
    expect(await places()).toEqual(off);
    await page.evaluate(() => {
      window.audio.isBlocked = true;
      for (const context of window.audio.contexts) context.change('suspended');
    });
    await button(page, 'Play').click();
    await page.clock.runFor(1100);
    await expect(note(page)).toBeVisible();
    await button(page, 'Pause').click();
    await goTo(page, 0);
    expect(await places()).toEqual(off);
    await check('blocked');
  });
}

test('at full volume, as many as there can be at once aren’t cut off, and don’t click', async ({
  page,
}) => {
  const all = Object.keys(RECIPES) as SoundName[];
  const most = (samples: number[]) => Math.max(...samples.map(Math.abs));
  const together = await page.evaluate((given) => window.replay.mix(given, 100), [
    'shot',
    'hit',
    'move-failed',
    'win',
  ] as SoundName[]);
  expect(most(together)).toBeLessThan(1);
  for (const name of all) {
    const [loud, half, silent] = await page.evaluate(
      async (one) => [
        await window.replay.mix([one], 100),
        await window.replay.mix([one], 50),
        await window.replay.mix([one], 0),
      ],
      name,
    );
    const seconds = render(RECIPES[name]).length / SAMPLE_RATE;
    expect(most(loud), name).toBeGreaterThan(0.1);
    expect(most(loud), name).toBeLessThan(0.27);
    expect(most(half) / most(loud)).toBeCloseTo(0.25, 2);
    expect(most(silent)).toBe(0);
    // It's over when it should be, and there is silence after it.
    expect(most(loud.slice(Math.ceil(seconds * 48_000) + 64)), name).toBeLessThan(0.0005);
    expect(most(loud.slice(0, 20)), name).toBeLessThan(0.05);
  }
});

test('works with the browser’s own audio too', async ({ page }) => {
  await page.evaluate(() => {
    const states: string[] = [];
    Object.assign(window, { states });
    window.AudioContext = class extends AudioContext {
      override createBufferSource() {
        states.push(this.state);
        return super.createBufferSource();
      }
    };
  });
  await show(page, { log: win, cast: you });
  await sound(page).click();
  await button(page, 'Play').click();
  const states = () => page.evaluate(() => (window as unknown as { states: string[] }).states);
  // The browser takes its own time to start, so go on until something was played.
  await expect
    .poll(async () => {
      await page.clock.runFor(100);
      return (await states()).length;
    })
    .toBeGreaterThan(2);
  expect((await states()).every((state) => state === 'running')).toBe(true);
  await expect(sound(page)).toHaveAttribute('aria-checked', 'true');
  await expect(note(page)).toHaveCount(0);
});

test('without Web Audio, says so, and the replay plays on', async ({ page }) => {
  await page.evaluate(() => {
    Object.assign(window, { AudioContext: undefined });
  });
  await show(page, { log: win, cast: you });
  await sound(page).click();
  await expect(note(page)).toHaveText(
    'This browser can’t play sound. The replay goes on without it.',
  );
  await expect(sound(page)).toHaveAttribute('aria-checked', 'false');
  await button(page, 'Play').click();
  await page.clock.runFor(5000);
  await expectTurn(page, 5, 5);
});
