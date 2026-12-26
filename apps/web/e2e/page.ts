import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { e2ePorts } from './ports.ts';

/** Every kind of screen the app can show. */
export const screens = [
  '/',
  '/workshop',
  '/workshop?bot=hunter&editor=blocks',
  '/workshop?bot=hunter&editor=text',
  '/workshop?bot=hunter',
  '/workshop?bot=nobody&editor=text',
  '/replays',
  '/replays/practice/nothing-here',
  '/leaderboard',
  '/workshop/submit',
  '/workshop/rivals',
  '/leaderboard?page=2',
  '/replays/ranked/nothing-here',
  '/ranked/nothing-here',
  '/no-such-page',
];

/** Opens a screen and waits until all of it is there, with its text drawn in its own fonts. */
export async function open(page: Page, path: string) {
  await page.goto(path);
  await allThere(page);
}

/** Waits until all of the screen that is open is there, with nothing still on its way. */
export async function allThere(page: Page) {
  await page.getByRole('heading', { level: 1 }).waitFor();
  await page.getByText('is loading…').waitFor({ state: 'detached' });
  await page.evaluate(() => document.fonts.ready);
}

/**
 * Opens a screen on a clock that then stands still, except where the test moves it. React needs
 * the clock to show what has loaded, so it goes on in small steps until the screen is there.
 */
export async function openStill(page: Page, path: string) {
  // Or the clock's jump would move what is on the screen now.
  await page.goto('about:blank');
  await page.clock.install();
  await page.clock.pauseAt(Date.now() + 60_000);
  await page.goto(path);
  await runUntil(page, async () => {
    const isLoading = (await page.getByText(/is loading…|^Loading/).count()) > 0;
    return !isLoading && (await page.getByRole('heading', { level: 1 }).count()) > 0;
  });
  await page.evaluate(() => document.fonts.ready);
}

/** Waits for a screen that a link of the game leads to, on a clock that stands still. */
export const arrive = (page: Page, title: string | RegExp) =>
  runUntil(
    page,
    async () => (await page.getByRole('heading', { level: 1, name: title }).count()) > 0,
  );

/** Moves the clock on in steps that are too short for anything to turn over. */
export async function runUntil(page: Page, isDone: () => Promise<boolean>) {
  while (!(await isDone())) await page.clock.runFor(20);
}

/** The storage key of a script is this and its ID. */
export const KEY = 'bot-arena:script:';

/** Stores scripts by ID before the game opens. */
export async function store(page: Page, scripts: Record<string, string>) {
  await page.goto('/fonts/barlow-OFL.txt');
  await page.evaluate(
    ([prefix, entries]) => {
      for (const [id, data] of entries) localStorage.setItem(prefix + id, data);
    },
    [KEY, Object.entries(scripts)] as const,
  );
}

export const stored = (page: Page) =>
  page.evaluate(() => Object.fromEntries(Object.entries(localStorage)) as Record<string, string>);

/**
 * Lists everything from now on that could carry a script out of the page: console messages, and
 * requests for anything but a file of the game or a screen in `opened`. The list grows as they come.
 */
export function watchLeaks(page: Page, opened: string[]): string[] {
  const { WEB_PORT } = e2ePorts();
  // What the server under test serves, as `playwright.config.ts` builds it.
  const site = resolve(import.meta.dirname, `../node_modules/.cache/e2e/${WEB_PORT}`);
  const leaks: string[] = [];
  page.on('request', (request) => {
    const url = request.url();
    // A picture inside a style sheet, which nothing sends.
    if (url.startsWith('data:')) return;
    const { origin, pathname, search } = new URL(url);
    const isOwn = origin === `http://127.0.0.1:${WEB_PORT}`;
    const isFile = search === '' && /\.\w+$/.test(pathname) && existsSync(site + pathname);
    const isScreen = request.isNavigationRequest() && opened.includes(pathname + search);
    const isPlain = request.method() === 'GET' && request.postData() === null;
    if (!isOwn || !isPlain || !(isFile || isScreen)) leaks.push(`${request.method()} ${url}`);
  });
  page.on('websocket', (socket) => leaks.push(socket.url()));
  page.on('console', (message) => leaks.push(message.text()));
  return leaks;
}

export type Point = readonly [x: number, y: number];

/** The drawn colors at some points of the window, as `rgb(r, g, b)`. */
export async function colorsAt(page: Page, points: readonly Point[]): Promise<string[]> {
  const png = (await page.screenshot({ scale: 'css' })).toString('base64');
  return page.evaluate(
    async ([data, at]) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = new OffscreenCanvas(image.naturalWidth, image.naturalHeight);
      const context = canvas.getContext('2d');
      if (!context) throw new Error('This browser has no 2D canvas');
      context.drawImage(image, 0, 0);
      return at.map(([x, y]) => {
        const [r, g, b] = context.getImageData(Math.floor(x), Math.floor(y), 1, 1).data;
        return `rgb(${r}, ${g}, ${b})`;
      });
    },
    [png, points] as const,
  );
}

/** How far apart two `rgb()` colors are, as the largest difference in one channel. */
export function distance(a: string, b: string): number {
  const channels = (color: string) => (color.match(/\d+/g) ?? []).slice(0, 3).map(Number);
  const other = channels(b);
  return Math.max(...channels(a).map((value, index) => Math.abs(value - (other[index] ?? NaN))));
}

export async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('Nothing is drawn there');
  return { ...box, right: box.x + box.width, bottom: box.y + box.height };
}

/** Pairs of things that are drawn over each other, and things that stick out of the window. */
export function layoutProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const things: { name: string; node: Node; rect: DOMRect }[] = [];
    // Only what these show: the rest of a long script, list, palette or name is cut off. So is a
    // text for screen readers only.
    const scrolled =
      'bdi, pre, thead, [role=status], [class*=spoken], .injectionDiv, .cm-scroller, section[aria-labelledby] ul';
    const cut = (rect: DOMRect, { left, top, right, bottom }: DOMRect) => {
      const [x, y] = [Math.max(rect.left, left), Math.max(rect.top, top)];
      const width = Math.min(rect.right, right) - x;
      return new DOMRect(x, y, Math.max(0, width), Math.max(0, Math.min(rect.bottom, bottom) - y));
    };
    const shownOf = (rect: DOMRect, element: Element) => {
      let shown = rect;
      let area = element.closest(scrolled);
      for (; area; area = area.parentElement?.closest(scrolled) ?? null) {
        shown = cut(shown, area.getBoundingClientRect());
      }
      return shown;
    };
    for (const element of document.querySelectorAll('a, button, label, input, svg')) {
      // Blockly draws its workspace, palette and scrollbars as pictures on top of each other, and a
      // replay has its bots' names over the arena. The texts in them are still checked.
      if (element.matches('.injectionDiv svg, [role=img] svg')) continue;
      const name = `<${element.tagName.toLowerCase()}> ${element.textContent}`;
      things.push({ name, node: element, rect: shownOf(element.getBoundingClientRect(), element) });
    }
    const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      const node = texts.currentNode;
      // CodeMirror keeps a hidden number to size its column.
      const parent = node.parentElement;
      if (!parent?.checkVisibility({ visibilityProperty: true })) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const name = `"${node.textContent}"`;
      for (const rect of range.getClientRects()) {
        things.push({ name, node, rect: shownOf(rect, parent) });
      }
    }
    const drawn = things.filter(({ rect }) => rect.width > 0 && rect.height > 0);
    const width = document.documentElement.clientWidth;
    const problems = drawn
      .filter(({ rect }) => rect.left < 0 || rect.right > width || rect.top < 0)
      .map(({ name }) => `${name} is outside the window`);
    if (document.documentElement.scrollWidth > width) problems.push('The page scrolls sideways');
    const headingOf = ({ node }: { node: Node }) => node.parentElement?.closest('h1');
    drawn.forEach((a, index) => {
      for (const b of drawn.slice(index + 1)) {
        // Lines of one heading are set tight, and a control contains its own label.
        if (a.node.contains(b.node) || b.node.contains(a.node)) continue;
        if (headingOf(a) && headingOf(a) === headingOf(b)) continue;
        const across = Math.min(a.rect.right, b.rect.right) - Math.max(a.rect.left, b.rect.left);
        const down = Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top);
        if (across > 1 && down > 1) problems.push(`${a.name} overlaps ${b.name}`);
      }
    });
    return problems;
  });
}

/** Text drawn smaller than `limit` CSS pixels, including text scaled down inside a picture. */
export function textSmallerThan(page: Page, limit: number): Promise<string[]> {
  return page.evaluate((smallest) => {
    const found: string[] = [];
    const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let count = 0;
    while (texts.nextNode()) {
      const parent = texts.currentNode.parentElement;
      if (!parent || !texts.currentNode.textContent?.trim() || !parent.checkVisibility()) continue;
      count += 1;
      const scale = parent instanceof SVGGraphicsElement ? (parent.getScreenCTM()?.a ?? 1) : 1;
      const size = parseFloat(getComputedStyle(parent).fontSize) * scale;
      if (size < smallest) found.push(`${size}px: ${texts.currentNode.textContent}`);
    }
    if (count === 0) found.push('The page has no text');
    return found;
  }, limit);
}
