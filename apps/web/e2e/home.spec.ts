import { expect, test, type Page } from '@playwright/test';
import {
  boxOf,
  colorsAt,
  distance,
  layoutProblems,
  open,
  store,
  stored,
  type Point,
} from './page.ts';

// What docs/design/01-home.png shows. Its sizes are on a page 1440 px wide.
const bots = [
  { name: 'Charger', description: 'Closes the distance and shoots on sight.' },
  { name: 'Sentry', description: 'Holds its ground and turns to cover every side.' },
  { name: 'Hunter', description: 'Uses radar to track the enemy down.' },
];
const buttons = [
  { button: 'Build with blocks', editor: 'blocks', script: 'Block script, saved in this browser' },
  { button: 'Write it as text', editor: 'text', script: 'Text script, saved in this browser' },
];

test('the page loads without errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  await page.goto('/');

  await expect(page).toHaveTitle('Bot Arena');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Script a robot. Watch it fight.',
  );
  expect(errors).toEqual([]);
});

test.describe('at 1350 px wide, the design’s', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1350, height: 844 });
    await open(page, '/');
  });

  test('copy', async ({ page }) => {
    const lines = (await page.locator('body').innerText()).split('\n').map((line) => line.trim());
    expect(lines.filter(Boolean)).toEqual([
      'Bot Arena',
      'Workshop',
      'Replays',
      'Leaderboard',
      'Sign in',
      'Script a robot.',
      'Watch it fight.',
      'Build a robot that wins from any start.',
      'Pick a bot that already works, change one thing, and run a match. You don’t need an account or any code.',
      'Start from',
      ...bots.flatMap(({ name, description }) => [name, description]),
      'Build with blocks',
      'Write it as text',
      'Your bot',
      'Opponent',
      'Energy, restores 1 health and breaks ties',
    ]);
    await expect(page.getByRole('radio', { name: 'Hunter' })).toBeChecked();
  });

  for (const [text, family, size, weight, color] of [
    ['Bot Arena', 'Chakra Petch', 20, 700, '#e9eef4'],
    ['Workshop', 'Barlow', 17, 500, '#b6bfce'],
    ['Script a robot.', 'Chakra Petch', 60, 700, '#e9eef4'],
    ['Pick a bot', 'Barlow', 19, 400, '#b6bfce'],
    ['Start from', 'Barlow', 17, 600, '#e9eef4'],
    ['Hunter', 'Chakra Petch', 19, 600, '#e9eef4'],
    ['Uses radar', 'Barlow', 16, 400, '#b6bfce'],
    ['Build with blocks', 'Chakra Petch', 19, 700, '#0b0e15'],
    ['Write it as text', 'Barlow', 18, 600, '#ffe14a'],
    ['Opponent', 'Barlow', 16, 400, '#b6bfce'],
  ] as const) {
    test(`type and color of “${text}”`, async ({ page }) => {
      const element = page.getByText(text).first();
      await expect(element).toHaveCSS('font-family', new RegExp(`^"?${family}"?,`));
      await expect(element).toHaveCSS('font-size', `${size}px`);
      await expect(element).toHaveCSS('font-weight', String(weight));
      await expect(element).toHaveCSS('color', rgb(color));
      // Otherwise the browser would be drawing a stand-in.
      const loaded = await page.evaluate(
        ([name, value]) =>
          [...document.fonts].some(
            (font) =>
              font.family.replaceAll('"', '') === name &&
              font.weight === value &&
              font.status === 'loaded',
          ),
        [family, String(weight)] as const,
      );
      expect(loaded).toBe(true);
    });
  }

  test('layout', async ({ page }) => {
    const heading = await boxOf(page.getByRole('heading', { level: 1 }));
    const cards = await Promise.all(
      bots.map(({ name }) => boxOf(page.locator('label', { hasText: name }))),
    );
    const main = await boxOf(page.getByRole('link', { name: 'Build with blocks' }));
    const text = await boxOf(page.getByRole('link', { name: 'Write it as text' }));
    const arena = await boxOf(page.getByRole('img'));
    const key = await boxOf(page.getByRole('listitem').last());

    // One column of a heading, three equal cards and the buttons.
    expect(heading.x).toBe(64);
    for (const card of cards) {
      expect([card.x, card.width, Math.round(card.height)]).toEqual([64, 440, 76]);
    }
    const [first, second, third] = cards.map(({ y }) => Math.round(y));
    expect(first).toBeGreaterThan(heading.bottom);
    expect([(second ?? 0) - (first ?? 0), (third ?? 0) - (second ?? 0)]).toEqual([84, 84]);
    expect([main.x, main.height]).toEqual([64, 56]);
    // As wide as its label, which each system draws slightly differently.
    expect(Math.abs(main.width - 213)).toBeLessThanOrEqual(6);
    expect(main.y - (cards[2]?.bottom ?? 0)).toBeCloseTo(24, 0);
    expect(text.x - main.right).toBeCloseTo(24, 0);
    expect(text.y + text.height / 2).toBeCloseTo(main.y + main.height / 2, 0);

    // The arena fills the space to their right, with its key below.
    expect(arena.x).toBeCloseTo(552, 0);
    expect(arena.right).toBeCloseTo(1302, 0);
    expect(key.y).toBeGreaterThan(arena.bottom);
    expect(await layoutProblems(page)).toEqual([]);
  });

  test('cards, also where the system draws text wide enough to wrap', async ({ page }) => {
    await page.addStyleTag({ content: 'label { letter-spacing: 0.04em }' });
    const heights = await Promise.all(
      bots.map(async ({ name, description }) => [
        (await boxOf(page.getByText(description))).height > 30,
        (await boxOf(page.locator('label', { hasText: name }))).height,
      ]),
    );
    expect(heights).toContainEqual([true, 76]);
    expect(new Set(heights.map(([, height]) => height))).toEqual(new Set([76]));
  });

  test('colors', async ({ page }) => {
    const card = await boxOf(page.locator('label', { hasText: 'Charger' }));
    const chosen = await boxOf(page.locator('label', { hasText: 'Hunter' }));
    const main = await boxOf(page.getByRole('link', { name: 'Build with blocks' }));
    const expected: [string, Point][] = [
      ['#0b0e15', [20, 200]],
      ['#0b0e15', [900, 20]],
      ['#2a3341', [900, 64]],
      ['#2a3341', [card.x + 1, card.y + 30]],
      ['#11151e', [card.right - 10, card.y + 30]],
      ['#ffe14a', [chosen.x + 1, chosen.y + 30]],
      ['#1d2029', [chosen.right - 10, chosen.y + 30]],
      ['#ffe14a', [main.x + 10, main.y + 10]],
    ];
    await expectColors(page, expected);
  });

  test('arena', async ({ page }) => {
    const arena = await boxOf(page.getByRole('img'));
    const scale = arena.width / 963;
    /** The middle of a cell, raised by `up`, on the design's own grid. */
    const at = (x: number, y: number, up = 0): Point => [
      arena.x + (481.5 + (x - y) * 40) * scale,
      arena.y + (87.5 + (x + y + 1) * 25 - up) * scale,
    ];
    const cells = (list: string) =>
      list.split(' ').map((cell) => cell.split(',').map(Number) as [number, number]);
    const walls = cells('6,1 8,2 9,2 6,3 4,4 1,5 4,5 7,6 10,6 7,7 5,8 2,9 3,9 5,10');
    const energy = cells('4,1 1,8 10,3 7,10');

    await expectColors(page, [
      // The pyramid's tip covers part of (5,8), so each wall is checked left of its middle.
      ...walls.map(([x, y]): [string, Point] => {
        const [left, top] = at(x, y, 30);
        return ['#33435a', [left - 15, top]];
      }),
      ...energy.map(([x, y]): [string, Point] => ['#6ef2a0', at(x, y, 20)]),
      ['#101622', at(2, 2)],
      ['#ffe14a', at(6.1, 8.9, 15)],
      ['#ff7eaa', at(10, 9, 38)],
      ['#fff8ca', at(7.5, 9, 26.75)],
    ]);
  });
});

/** `#rrggbb` as `rgb(r, g, b)`. */
function rgb(hex: string) {
  return `rgb(${(hex.match(/\w\w/g) ?? []).map((channel) => parseInt(channel, 16)).join(', ')})`;
}

async function expectColors(page: Page, expected: readonly [string, Point][]) {
  const drawn = await colorsAt(
    page,
    expected.map(([, point]) => point),
  );
  const wrong = expected.flatMap(([hex, point], index) => {
    const actual = drawn[index] ?? '';
    if (distance(actual, rgb(hex)) <= 2) return [];
    return [`${rgb(hex)} at ${point.join()}, but found ${actual}`];
  });
  expect(wrong).toEqual([]);
}

// Safari only reaches links with Option held, unless the player changes a setting.
const tab = (browserName: string) =>
  browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab';

/** The focus ring as drawn: the color just outside each side of what has it. */
async function expectRing(page: Page, box: Awaited<ReturnType<typeof boxOf>>) {
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  // The ring is 3 px wide and starts 3 px out, so its middle is 4.5 px out.
  const sides: Point[] = [
    [x, box.y - 4.5],
    [x, box.bottom + 4.5],
    [box.x - 4.5, y],
    [box.right + 4.5, y],
  ];
  const cyan = rgb('#3fe0f0');
  const drawn = await colorsAt(page, sides);
  expect(drawn.map((color) => distance(color, cyan) <= 40)).toEqual([true, true, true, true]);
}

test('a player can choose a bot by keyboard, and see where the focus is', async ({
  page,
  browserName,
}) => {
  await open(page, '/');
  const names = ['Bot Arena', 'Workshop', 'Replays', 'Leaderboard', 'Sign in'];
  for (const name of names) {
    await page.keyboard.press(tab(browserName));
    const link = page.getByRole('banner').getByRole('link', { name });
    await expect(link).toBeFocused();
    await expectRing(page, await boxOf(link));
  }

  await page.keyboard.press(tab(browserName));
  for (const [key, name] of [
    [null, 'Hunter'],
    // Safari doesn't go round from the last choice to the first.
    ['ArrowUp', 'Sentry'],
    ['ArrowUp', 'Charger'],
    ['ArrowDown', 'Sentry'],
  ] as const) {
    if (key) await page.keyboard.press(key);
    const radio = page.getByRole('group', { name: 'Start from' }).getByRole('radio', { name });
    await expect(radio).toBeFocused();
    await expect(radio).toBeChecked();
    await expect(radio).toHaveAccessibleDescription(
      bots.find((bot) => bot.name === name)?.description ?? '',
    );
    await expectRing(page, await boxOf(page.locator('label', { hasText: name })));
  }

  // The ring marks keyboard focus, so choosing with the mouse takes it away.
  const card = page.locator('label', { hasText: 'Charger' });
  await card.click();
  await expect(page.getByRole('radio', { name: 'Charger' })).toBeChecked();
  await expect(card).toHaveCSS('outline-style', 'none');
});

buttons.forEach(({ button, editor, script }, index) => {
  test(`a player can choose “${button}” by keyboard`, async ({ page, browserName }) => {
    await open(page, '/');
    await page.getByRole('radio', { name: 'Hunter' }).focus();
    await page.keyboard.press('ArrowUp');
    for (let press = 0; press <= index; press += 1) await page.keyboard.press(tab(browserName));
    const link = page.getByRole('link', { name: button });
    await expect(link).toBeFocused();
    await expectRing(page, await boxOf(link));

    await page.keyboard.press('Enter');

    await expect(page).toHaveURL(`/workshop?bot=sentry&editor=${editor}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sentry');
    await expect(page.getByText(script)).toBeVisible();
  });

  for (const { name } of bots) {
    test(`“${button}” opens ${name}, and the address keeps it`, async ({ page, context }) => {
      await page.goto('/');
      await page.getByText(name, { exact: true }).click();
      await page.getByRole('link', { name: button }).click();
      await expect(page).toHaveURL(`/workshop?bot=${name.toLowerCase()}&editor=${editor}`);

      const shared = await context.newPage();
      await shared.goto(page.url());
      await page.reload();
      for (const tab of [page, shared]) {
        await expect(tab.getByRole('heading', { level: 1 })).toHaveText(name);
        await expect(tab.getByText(script)).toBeVisible();
      }
    });
  }
});

test('the chosen bot is still chosen after Back, Forward and a refresh', async ({ page }) => {
  const charger = page.getByRole('radio', { name: 'Charger' });
  await page.goto('/leaderboard');
  await page.getByRole('link', { name: 'Choose a bot' }).click();
  await expect(page.getByRole('radio', { name: 'Hunter' })).toBeChecked();
  const entries = await page.evaluate(() => history.length);
  await page.getByText('Sentry', { exact: true }).click();
  await page.getByText('Charger', { exact: true }).click();
  await expect(charger).toBeChecked();
  expect(await page.evaluate(() => history.length)).toBe(entries);

  await page.getByRole('link', { name: 'Build with blocks' }).click();
  await expect(page).toHaveURL('/workshop?bot=charger&editor=blocks');
  await page.goBack();
  await expect(charger).toBeChecked();
  await page.getByRole('link', { name: 'Write it as text' }).click();
  await expect(page).toHaveURL('/workshop?bot=charger&editor=text');

  await page.goBack();
  await expect(charger).toBeChecked();
  await page.reload();
  await expect(charger).toBeChecked();

  // One Back leaves the home page, and Forward returns to the same choice.
  await page.goBack();
  await expect(page).toHaveURL('/leaderboard');
  await page.goForward();
  await expect(charger).toBeChecked();
});

test('choosing a bot keeps the focus and the scroll position', async ({ page }) => {
  await page.setViewportSize({ width: 1350, height: 500 });
  // Links from elsewhere often add something to the address.
  await open(page, '/?from=newsletter');
  await page.evaluate(() => {
    window.scrollTo(0, 200);
  });
  const scrolled = () => page.evaluate(() => window.scrollY);
  expect(await scrolled()).toBe(200);

  await page.getByRole('radio', { name: 'Hunter' }).focus();
  for (const name of ['Sentry', 'Charger']) {
    await page.keyboard.press('ArrowUp');
    await expect(page.getByRole('radio', { name })).toBeChecked();
    await expect(page.getByRole('radio', { name })).toBeFocused();
    expect(await scrolled()).toBe(200);
  }

  await page.getByText('Sentry', { exact: true }).click();
  await expect(page.getByRole('radio', { name: 'Sentry' })).toBeChecked();
  expect(await scrolled()).toBe(200);
});

test('a choice takes effect at once', async ({ page }) => {
  await open(page, '/');
  const link = await page.getByRole('radio', { name: 'Charger' }).evaluate((radio) => {
    (radio as HTMLInputElement).click();
    const chosen = document.querySelector<HTMLInputElement>('input:checked')?.labels?.[0];
    return [chosen?.innerText, document.querySelector('main a')?.getAttribute('href')];
  });
  expect(link).toEqual([expect.stringContaining('Charger'), '/workshop?bot=charger&editor=blocks']);
});

test('a history entry with an unknown bot starts with Hunter', async ({ page }) => {
  await open(page, '/');
  await page.getByText('Sentry', { exact: true }).click();
  await expect(page.getByRole('radio', { name: 'Sentry' })).toBeChecked();
  const found = await page.evaluate(() => {
    const entry = JSON.stringify(history.state);
    history.replaceState(JSON.parse(entry.replace('sentry', 'nobody')), '');
    return entry.includes('sentry');
  });
  expect(found).toBe(true);
  await page.reload();
  await expect(page.getByRole('radio', { name: 'Hunter' })).toBeChecked();
});

const toScripts = (page: Page) =>
  page.getByRole('main').getByRole('link', { name: 'Open your scripts' });

test('a player who has scripts gets to them, also by keyboard', async ({ page, browserName }) => {
  const mine = { format: 1, name: 'Mine', content: { type: 'text', text: 'move' } };
  await open(page, '/');
  await expect(toScripts(page)).toHaveCount(0);
  await store(page, { a: JSON.stringify(mine) });
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 720 });
    await open(page, '/');
    await expect(toScripts(page)).toBeInViewport({ ratio: 1 });
  }
  expect(await layoutProblems(page)).toEqual([]);
  for (const name of ['Bot Arena', 'Workshop', 'Replays', 'Leaderboard', 'Sign in']) {
    await page.keyboard.press(tab(browserName));
    await expect(page.getByRole('banner').getByRole('link', { name })).toBeFocused();
  }
  await page.keyboard.press(tab(browserName));
  await expect(toScripts(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/workshop');
  await page.getByRole('link', { name: 'Mine', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mine');
  // Looking stores nothing.
  expect(Object.keys(await stored(page))).toHaveLength(1);
});

test('scripts that the browser can’t store are led to as well, while they last', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get: () => {
        throw new DOMException('Blocked', 'SecurityError');
      },
    });
  });
  await open(page, '/');
  await expect(toScripts(page)).toHaveCount(0);
  await page.getByRole('link', { name: 'Build with blocks' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Hunter');
  await page.getByRole('banner').getByRole('link', { name: 'Bot Arena' }).click();
  await expect(toScripts(page)).toBeVisible();
});

/** Text, pictures and controls of the page's own content that stick out sideways. */
const sticksOut = (page: Page) =>
  page.getByRole('main').evaluate((main) => {
    const width = document.documentElement.clientWidth;
    return [main, ...main.querySelectorAll('*')]
      .filter((element) => {
        const { left, right } = element.getBoundingClientRect();
        // What a box cuts off can't be seen either.
        const isCut =
          element instanceof HTMLElement && element.scrollWidth > element.clientWidth + 1;
        const isInline = getComputedStyle(element).display === 'inline';
        return left < 0 || right > width || (isCut && !isInline);
      })
      .map(({ outerHTML }) => outerHTML.slice(0, 80));
  });

for (const isReturning of [false, true]) {
  const player = isReturning ? 'a player who has scripts' : 'a new player';
  test(`on a phone, ${player} sees the headline, every bot and both buttons`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    if (isReturning) {
      const mine = { format: 1, name: 'Mine', content: { type: 'text', text: 'move' } };
      await store(page, { a: JSON.stringify(mine) });
    }
    await open(page, '/');
    await expect(toScripts(page)).toHaveCount(isReturning ? 1 : 0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    expect(await sticksOut(page)).toEqual([]);
    const parts = [
      page.getByRole('heading', { level: 1 }),
      ...bots.map(({ description }) => page.getByText(description)),
      ...buttons.map(({ button }) => page.getByRole('link', { name: button })),
    ];
    for (const part of parts) await expect(part).toBeInViewport({ ratio: 1 });
    expect(await layoutProblems(page)).toEqual([]);
  });
}

test('in a narrow window, the page’s own content doesn’t scroll sideways', async ({ page }) => {
  await open(page, '/');
  // The header is wider than the narrowest of these, which isn't about the page's content.
  await page.addStyleTag({ content: 'header { display: none !important }' });
  for (const width of [320, 360, 480, 959, 960]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `${width}`).toBe(width);
    expect(await sticksOut(page), `${width}`).toEqual([]);
    expect(await layoutProblems(page), `${width}`).toEqual([]);
  }
});
