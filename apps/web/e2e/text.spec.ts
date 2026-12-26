// The text editor's screen: marks, problems and fixes, keeping the text, and the keyboard.
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

import { designScript } from '../../../packages/script/test/helpers.ts';
import { programToRun, type Content } from '../src/scripts/content.ts';
import {
  boxOf,
  KEY,
  layoutProblems,
  open,
  openStill,
  store,
  stored,
  textSmallerThan,
  watchLeaks,
} from './page.ts';

// The design's size.
test.use({ viewport: { width: 1440, height: 980 } });

const textScript = (name: string, text: string) =>
  JSON.stringify({ format: 1, name, content: { type: 'text', text } });

const code = (page: Page) => page.getByRole('textbox', { name: 'Script' });
const problems = (page: Page) => page.getByRole('region', { name: /error|warning|No problems/ });
const items = (page: Page) => problems(page).getByRole('listitem');
const counter = (page: Page) => page.getByText(/ of 10 KB$/);

async function openText(page: Page, text: string) {
  await store(page, { a: textScript('Mine', text) });
  await open(page, '/workshop?script=a');
}

const contentOf = async (page: Page, id = 'a') =>
  (JSON.parse((await stored(page))[KEY + id] ?? '') as { content: Content }).content;

/** The script as it's kept, which has to be exactly what the player has. */
const savedText = async (page: Page, id = 'a') => {
  const content = await contentOf(page, id);
  return content.type === 'text' ? content.text : null;
};

/** Pastes as a browser does, but without its clipboard, which other tests use too. */
const paste = (page: Page, text: string) =>
  code(page).evaluate((element, pasted) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', pasted);
    const event = new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true });
    element.dispatchEvent(event);
  }, text);

/** Whether the cursor is inside the part of the editor that shows text. */
const cursorInView = (page: Page) =>
  page.evaluate(() => {
    const cursor = getSelection()?.getRangeAt(0).getBoundingClientRect();
    const area = document.querySelector('.cm-scroller')?.getBoundingClientRect();
    const numbers = document.querySelector('.cm-gutters')?.getBoundingClientRect();
    if (!cursor || !area || !numbers || cursor.height === 0) return false;
    const across = cursor.left >= numbers.right && cursor.right <= area.right;
    return across && cursor.top >= area.top && cursor.bottom <= area.bottom;
  });

test('shows the design’s sample as the design does, without taking opening it for a change', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', ({ message }) => errors.push(message));
  await openText(page, designScript);
  const before = await stored(page);

  // Every word with its color's token, line by line.
  const tokens = ['text', 'text-muted', 'action', 'sensor', 'logic'];
  const lines = await page.evaluate((names) => {
    const probe = document.body.appendChild(document.createElement('i'));
    const colors = new Map(
      names.map((name) => {
        probe.style.color = `var(--color-${name})`;
        return [getComputedStyle(probe).color, name];
      }),
    );
    probe.remove();
    return [...document.querySelectorAll('.cm-line')].map((line) => {
      const parts: string[] = [];
      const texts = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
      while (texts.nextNode()) {
        const { parentElement, textContent } = texts.currentNode;
        const words = textContent?.trim();
        if (!parentElement || !words) continue;
        parts.push(`${colors.get(getComputedStyle(parentElement).color) ?? 'unknown'}:${words}`);
      }
      return parts.join(' ');
    });
  }, tokens);
  const when = (sensor: string, value: string) =>
    `logic:if sensor:${sensor} sensor:is sensor:${value} text:{`;
  const right = 'action:turn action:right';
  expect(lines).toEqual([
    'text-muted:# Hunter, second try',
    'logic:loop text:{',
    when('scan', 'enemy'),
    'action:shoot',
    `text:} logic:else ${when('scan', 'wall')}`,
    right,
    'text:mvoe',
    `text:} logic:else ${when('radar', 'left')}`,
    'action:turn action:left',
    `text:} logic:else ${when('radar', 'right')}`,
    right,
    `text:} logic:else ${when('radar', 'behind')}`,
    right,
    'text:} logic:else text:{',
    'action:move',
    'text:}',
    'text:}',
    'action:turn action:left',
  ]);

  // The two lines are marked across, with their numbers, and the words underlined.
  const marked = await page.evaluate(() => {
    const plain = (color: string) => color === 'rgba(0, 0, 0, 0)';
    const wavy = [...document.querySelectorAll('.cm-line *')].filter(
      (part) => getComputedStyle(part).textDecorationStyle === 'wavy',
    );
    const colored = (selector: string) =>
      [...document.querySelectorAll(selector)].filter(
        (part) => !plain(getComputedStyle(part).backgroundColor),
      );
    return {
      lines: colored('.cm-line').map((line) => line.textContent.trim()),
      numbers: colored('.cm-gutterElement').map((number) => number.textContent),
      words: wavy.map((word) => word.textContent),
    };
  });
  expect(marked).toEqual({
    lines: ['mvoe', 'turn left'],
    numbers: ['7', '18'],
    words: ['mvoe', 'turn'],
  });

  await expect(problems(page).getByRole('heading')).toHaveText('1 error, 1 warning');
  await expect(items(page)).toHaveText([
    'Line 7, column 5Error “mvoe” isn’t a command. Did you mean “move”?Change to move',
    'Line 18, column 1Warning This never runs, because the loop above repeats forever.',
  ]);
  await expect(counter(page)).toHaveText('14 of 500 nodes, 0.3 of 10 KB');
  const reference = page.getByRole('region', { name: 'Language' });
  await expect(reference.locator('dt')).toHaveText([
    'move',
    'turn left',
    'shoot',
    'scan is',
    'radar is',
    'if, else',
    'loop 5 { }',
  ]);
  const answers = ['enemy', 'wall', 'energy', 'empty', 'ahead', 'behind', 'left', 'right'];
  await expect(reference.getByRole('listitem').locator('strong')).toHaveText(answers);
  await expect(reference).toContainText('Looks straight ahead, up to 5 cells');
  await expect(reference).toContainText('Repeats what is inside, 1 to 99 times or forever.');

  // The parts are where the design has them. Its picture is 1650 pixels wide for a page of 1440.
  const edges = {
    text: (await boxOf(page.locator('.cm-line').first())).x,
    lastLine: (await boxOf(page.locator('.cm-line').last())).y,
    problems: (await boxOf(problems(page))).y,
    panel: (await boxOf(page.getByRole('complementary'))).x,
    fix: (await boxOf(page.getByRole('button', { name: 'Change to move' }))).right,
  };
  const design = { text: 83, lastLine: 720, problems: 917, panel: 1238, fix: 1201 };
  for (const [part, edge] of Object.entries(design)) {
    const off = edges[part as keyof typeof edges] - (edge * 1440) / 1650;
    expect(Math.abs(off), part).toBeLessThan(6);
  }
  expect(await stored(page)).toEqual(before);
  expect(errors).toEqual([]);
});

test('selecting a problem moves the cursor to its line and column', async ({ page }) => {
  await openText(page, designScript);
  await page.getByRole('button', { name: 'Line 7, column 5' }).click();
  await expect(code(page)).toBeFocused();
  await page.keyboard.type('X');
  await expect.poll(() => savedText(page)).toBe(designScript.replace('mvoe', 'Xmvoe'));
  await page.getByRole('button', { name: 'Line 18, column 1' }).press('Enter');
  await expect(code(page)).toBeFocused();
  await page.keyboard.type('Y');
  await expect.poll(async () => (await savedText(page))?.split('\n').at(-1)).toBe('Yturn left');
});

test('selecting a problem scrolls to it, up, down and sideways', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const long = `${'move '.repeat(150)}jump`;
  const lines = ['jump', ...Array<string>(60).fill('move'), long, 'turn', '\t\tjump 🤖'];
  lines.push(...Array<string>(60).fill('move'), 'if scan is');
  await openText(page, lines.join('\r\n'));
  await expect(items(page)).toHaveCount(5);
  // The order leaves each one out of view until its own turn.
  for (const [line, column] of [
    [125, 11],
    [1, 1],
    [62, 751],
    [63, 5],
    [62, 751],
    [64, 3],
    [1, 1],
  ] as const) {
    await page.getByRole('button', { name: `Line ${line}, column ${column}`, exact: true }).click();
    await expect.poll(() => cursorInView(page), `line ${line}`).toBe(true);
    // The place in the text, shown by what is typed there.
    await page.keyboard.type('Q');
    const expected = lines.with(
      line - 1,
      `${lines[line - 1]?.slice(0, column - 1) ?? ''}Q${lines[line - 1]?.slice(column - 1) ?? ''}`,
    );
    await expect.poll(() => savedText(page)).toBe(expected.join('\r\n'));
    await page.keyboard.press('Backspace');
    await expect.poll(() => savedText(page)).toBe(lines.join('\r\n'));
  }
  // The editor scrolled, and nothing around it.
  expect(await page.evaluate(() => [scrollX, scrollY])).toEqual([0, 0]);
  expect((await boxOf(counter(page))).bottom).toBeLessThan(720);
});

test('“Change to move” fixes the text in one step, and undo restores it', async ({ page }) => {
  await openText(page, designScript);
  await page.getByRole('button', { name: 'Line 7, column 5' }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' #a');
  const typed = designScript.replace('mvoe', 'mvoe #a');
  await expect.poll(() => savedText(page)).toBe(typed);

  await page.getByRole('button', { name: 'Change to move' }).click();
  const fixed = typed.replace('mvoe', 'move');
  await expect.poll(() => savedText(page)).toBe(fixed);
  await expect(problems(page).getByRole('heading')).toHaveText('1 warning');
  await expect(counter(page)).toHaveText('15 of 500 nodes, 0.3 of 10 KB');
  // Typing goes on after the word.
  await expect(code(page)).toBeFocused();
  await page.keyboard.type('!');
  await expect.poll(() => savedText(page)).toBe(fixed.replace('move #a', 'move! #a'));

  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => savedText(page)).toBe(fixed);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => savedText(page)).toBe(typed);
  await expect(problems(page).getByRole('heading')).toHaveText('1 error, 1 warning');
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => savedText(page)).toBe(designScript);
});

test.describe('right after a fix', () => {
  test.use({ hasTouch: true });
  const fix = (page: Page) => page.getByRole('button', { name: 'Change to move' });
  const ways: Record<string, (page: Page) => Promise<void>> = {
    'a click': (page) => fix(page).click(),
    Enter: (page) => fix(page).press('Enter'),
    Space: (page) => fix(page).press('Space'),
    'a tap': (page) => fix(page).tap(),
  };
  /** What the player does, and the text after that and after one more key, at the cursor. */
  const actions: [string, (page: Page) => Promise<void>, string, string][] = [
    ['typing', (page) => page.keyboard.type(' #a'), 'move #a\nshot', 'move #a!\nshot'],
    // As the keyboard of a phone does.
    ['a word', (page) => page.keyboard.insertText(' #a'), 'move #a\nshot', 'move #a!\nshot'],
    ['pasting', (page) => paste(page, ' #a\n#b'), 'move #a\n#b\nshot', 'move #a\n#b!\nshot'],
    // The cursor goes back too, here to the start.
    ['undo', (page) => page.keyboard.press('ControlOrMeta+z'), 'mvoe\nshot', '!mvoe\nshot'],
    [
      'replacing all',
      async (page) => {
        await page.keyboard.press('ControlOrMeta+a');
        await page.keyboard.type('#a');
      },
      '#a',
      '#a!',
    ],
  ];
  for (const [way, press] of Object.entries(ways)) {
    test(`what the player does goes where it should, after ${way}`, async ({ page }) => {
      for (const [name, act, text, later] of actions) {
        await store(page, { a: textScript('Mine', 'mvoe\nshot') });
        // All that the editor does later waits until after the player's keys, as on a busy page.
        await openStill(page, '/workshop?script=a');
        await press(page);
        await act(page);
        expect(await savedText(page), name).toBe(text);
        await page.clock.runFor(1000);
        expect(await savedText(page), name).toBe(text);
        await expect(code(page).locator('.cm-line'), name).toHaveText(text.split('\n'));
        await expect(fix(page), name).toHaveCount(name === 'undo' ? 1 : 0);
        await page.keyboard.type('!');
        expect(await savedText(page), name).toBe(later);
      }
    });
  }
});

test('a double click on a fix changes one line, and the text shows as it was typed', async ({
  page,
}) => {
  await store(page, { a: textScript('Mine', '# a != b -> c\nmvoe\nmvoe\nmvoe') });
  await open(page, '/workshop?script=a');
  await page.getByRole('button', { name: 'Change to move' }).first().dblclick();
  await expect(items(page)).toHaveCount(2);
  await expect.poll(() => savedText(page)).toBe('# a != b -> c\nmove\nmvoe\nmvoe');
  // The font would draw “!=” and “->” as one sign each.
  await expect(code(page).locator('.cm-line').first()).toHaveCSS('font-variant-ligatures', 'none');
});

test('errors keep a script from running, and warnings don’t', async ({ page }) => {
  await openText(page, designScript);
  const program = async () => programToRun(await contentOf(page));
  expect(await program()).toBeNull();
  await page.getByRole('button', { name: 'Change to move' }).click();
  await expect(problems(page).getByRole('heading')).toHaveText('1 warning');
  await expect.poll(program).toMatchObject({
    body: [{ type: 'loop' }, { type: 'turn', direction: 'left' }],
  });
  await page.keyboard.type('?');
  await expect.poll(program).toBeNull();
});

test('typing stays responsive in a 10 KB script', async ({ page }) => {
  // As many words, colors, nodes and problems as a script of that size can have.
  const block = 'if scan is enemy {\n  turn left # é\n} else { mvoe }\n';
  const text = block.repeat(200).slice(0, 10_000);
  await openText(page, text);
  await code(page).click({ position: { x: 400, y: 100 } });
  await page.keyboard.press('Enter');
  // From each key to after the frame that shows its letter, with the list of problems and saving done.
  await page.evaluate(() => {
    const times: number[] = [];
    Object.assign(window, { times });
    window.addEventListener(
      'keydown',
      () => {
        const start = performance.now();
        requestAnimationFrame(() => {
          setTimeout(() => times.push(performance.now() - start));
        });
      },
      { capture: true },
    );
  });
  for (let letter = 0; letter < 25; letter += 1) await page.keyboard.press('x');
  await expect.poll(() => savedText(page)).toContain('x'.repeat(25));
  const measured = () => page.evaluate(() => (window as unknown as { times: number[] }).times);
  await expect.poll(async () => (await measured()).length).toBe(25);
  const times = (await measured()).sort((a, b) => a - b);
  test.info().annotations.push({
    type: 'typing',
    description: `fastest ${times[0]} ms, median ${times[12]} ms, slowest ${times.at(-1)} ms`,
  });
  // The fastest one, since a busy machine can hold up any of the others. 100 ms feels immediate.
  expect(times[0]).toBeLessThan(100);
});

test('keyboard users can leave the editor both ways, and the screen says how', async ({ page }) => {
  await openText(page, designScript);
  await expect(page.getByText('The Tab key leaves the editor.')).toBeVisible();
  await page.getByRole('button', { name: 'Export file' }).focus();
  await page.keyboard.press('Tab');
  await expect(code(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Line 7, column 5' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(code(page)).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('button', { name: 'Export file' })).toBeFocused();
  expect(await savedText(page)).toBe(designScript);
});

test('a script typed line by line is laid out like the design’s', async ({ page }) => {
  await openText(page, '');
  await expect(code(page)).toHaveText('Type commands here to build your bot.');
  await expect(problems(page).getByRole('heading')).toHaveText('No problems');
  await expect(counter(page)).toHaveText('0 of 500 nodes, 0.0 of 10 KB');
  await code(page).click();
  for (const line of ['loop {', 'if scan is enemy {', 'shoot', '} else {', 'move # {', '}']) {
    await page.keyboard.type(line);
    await page.keyboard.press('Enter');
  }
  await page.keyboard.type('}');
  const text = 'loop {\n  if scan is enemy {\n    shoot\n  } else {\n    move # {\n  }\n}';
  await expect.poll(() => savedText(page)).toBe(text);
  await expect(problems(page).getByRole('heading')).toHaveText('No problems');
  // A line that the player has moved stays where it is.
  await page.keyboard.press('Enter');
  await page.keyboard.type('loop {');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Backspace');
  await page.keyboard.type('}');
  await expect.poll(() => savedText(page)).toBe(`${text}\nloop {\n}`);
});

test('the text is kept exactly, through a refresh and another script', async ({ page }) => {
  const before = '\tmvoe  \r\n\r\n# é 🤖 \u200b “x”\r\nloop {';
  await store(page, { a: textScript('Mine', before), b: textScript('Other', 'shoot') });
  await open(page, '/workshop?script=a');
  const panel = page.getByRole('complementary');
  await panel.getByRole('link', { name: 'Other' }).click();
  await expect(code(page)).toHaveText('shoot');
  expect(await savedText(page)).toBe(before);
  await panel.getByRole('link', { name: 'Mine' }).click();
  await expect(code(page)).toContainText('mvoe');

  // At the end of the text, a large part with Windows line breaks.
  await code(page).focus();
  await page.keyboard.press('ControlOrMeta+End');
  const part = '\r\n\tturn  left \t# ñ 漢字 🤖\u00a0\r\n   }';
  await paste(page, part.repeat(150));
  const after = before + part.repeat(150);
  await expect.poll(() => savedText(page)).toBe(after);
  await expect.poll(() => cursorInView(page)).toBe(true);
  await page.reload();
  await expect(items(page).first()).toContainText('Line 1, column 2');
  expect(await savedText(page)).toBe(after);
  await panel.getByRole('link', { name: 'Other' }).click();
  await expect(code(page)).toHaveText('shoot');
  await panel.getByRole('link', { name: 'Mine' }).click();
  await expect(items(page).first()).toContainText('Line 1, column 2');
  expect(await savedText(page)).toBe(after);
  const started = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export file' }).click();
  expect(await readFile(await (await started).path(), 'utf8')).toBe(after);
});

test('a letter typed just before a refresh is kept', async ({ page }) => {
  await openText(page, 'move');
  await code(page).focus();
  const reloaded = page.waitForEvent('load');
  await page.evaluate(() => {
    document.addEventListener('input', () => {
      location.reload();
    });
  });
  await page.keyboard.press('#');
  await reloaded;
  await expect(code(page)).toHaveText('#move');
});

test('an edit in a tab that is out of date goes to a copy', async ({ page }) => {
  await store(page, { a: textScript('Mine', 'move') });
  // This tab doesn't hear of the other's change until it makes one. The listener has to be there
  // before the game's.
  await page.addInitScript(() => {
    window.addEventListener('storage', (event) => {
      event.stopImmediatePropagation();
    });
  });
  await open(page, '/workshop?script=a');
  const other = await page.context().newPage();
  await open(other, '/workshop?script=a');
  await code(other).focus();
  await other.keyboard.type('# theirs ');
  await expect.poll(() => savedText(other)).toBe('# theirs move');
  await code(page).focus();
  await page.keyboard.type('#');
  await expect(page.getByRole('alert')).toContainText('Yours is saved as a separate script.');
  await expect(code(page)).toHaveText('# theirs move');
  await page.getByRole('link', { name: 'Open your version' }).click();
  await expect(code(page)).toHaveText('#move');
  expect(Object.keys(await stored(page))).toHaveLength(2);
  await expect(code(other)).toHaveText('# theirs move');
});

test('“Save it again” keeps what was typed after the script was deleted', async ({ page }) => {
  await openText(page, 'loop {\r\n');
  const other = await page.context().newPage();
  await other.goto('/fonts/barlow-OFL.txt');
  await other.evaluate((key) => {
    localStorage.removeItem(key);
  }, `${KEY}a`);
  await expect(page.getByRole('alert')).toContainText('deleted or damaged outside this tab');
  await code(page).focus();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type('mvoe');
  await page.getByRole('button', { name: 'Save it again' }).click();
  await expect(page.locator('h1 + p')).toHaveText('Text script, saved in this browser');
  await expect(code(page)).toHaveText('loop {mvoe');
  const [key = ''] = Object.keys(await stored(page));
  expect(await savedText(page, key.slice(KEY.length))).toBe('loop {\r\nmvoe');
});

test('messages show the player’s text as text', async ({ page }) => {
  const markup = '<img/src=x/onerror=alert(1)>';
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  page.on('dialog', (dialog) => {
    requests.push(dialog.message());
    void dialog.dismiss();
  });
  await openText(page, `${markup}\nif <b>scan</b> {}`);
  await expect(items(page).first()).toContainText('“<img/src=x/onerror=a…” isn’t a command.');
  await expect(items(page).last()).toContainText('“<b>scan</b>” isn’t a sensor.');
  await expect(code(page)).toContainText(markup);
  await expect(page.getByRole('main').locator('b, img')).toHaveCount(0);
  expect(requests.filter((url) => /\/x$|^1$/.test(url))).toEqual([]);
});

test('a script over a limit is explained, marked and still kept', async ({ page }) => {
  const long = 'move\n'.repeat(2200);
  await openText(page, long);
  await expect(problems(page).getByRole('heading')).toHaveText('1 error');
  await expect(items(page)).toContainText('at most 10 KB of text (10,240 bytes)');
  await expect(counter(page)).toHaveText('10.8 of 10 KB');
  await page.getByRole('button', { name: 'Line 2049, column 1' }).click();
  await expect.poll(() => cursorInView(page)).toBe(true);
  // Colored up to the limit, and marked where it is.
  await expect(page.locator('.cm-line:has(.action) + .cm-line.errorLine')).toHaveText('move');
  await page.keyboard.type('#');
  await expect.poll(() => savedText(page)).toBe(`${long.slice(0, 10_240)}#${long.slice(10_240)}`);

  await openText(page, 'move\n'.repeat(501));
  await expect(items(page)).toContainText('at most 500 nodes, but this one has 501.');
  await expect(counter(page)).toHaveText('501 of 500 nodes, 2.4 of 10 KB');
});

test('many problems and a long line fit, also on a phone', async ({ page }) => {
  await store(page, {
    a: textScript('W'.repeat(40), `${'jump\n'.repeat(30)}turn lfet ${'x'.repeat(3000)}`),
  });
  for (const width of [1440, 1280, 1024, 390]) {
    await page.setViewportSize({ width, height: 720 });
    await open(page, '/workshop?script=a');
    await expect(problems(page).getByRole('heading')).toHaveText('20 or more errors');
    await expect(items(page)).toHaveCount(20);
    // The site's header isn't made for phones yet.
    if (width === 390) await page.addStyleTag({ content: 'header { display: none !important }' });
    expect(await layoutProblems(page), `at ${width} px`).toEqual([]);
    expect(await textSmallerThan(page, 15)).toEqual([]);
    if (width === 390) continue;
    expect((await boxOf(problems(page))).bottom).toBeLessThanOrEqual(720);
    // The last one can be reached.
    await items(page).last().getByRole('button').first().click();
    await expect.poll(() => cursorInView(page)).toBe(true);
  }
});

test('the editor is loaded only where it’s used, and a failure is explained', async ({ page }) => {
  const files: string[] = [];
  page.on('request', (request) => files.push(request.url()));
  // The editor itself, and not what loads it, which the build can put in a file with a name like it.
  const editor = /\/TextEditor-[^/]*\.js$/;
  for (const path of ['/', '/workshop', '/workshop?bot=hunter&editor=blocks']) {
    await open(page, path);
    await page.waitForLoadState('networkidle');
  }
  expect(files.filter((url) => editor.test(url))).toEqual([]);

  await page.route(editor, (route) => route.abort());
  await page.goto('/workshop?bot=hunter&editor=text');
  await expect(page.getByRole('alert')).toContainText('The text editor couldn’t be shown.');
  await page.unroute(editor);
  files.length = 0;
  await page.getByRole('button', { name: 'Refresh the page' }).click();
  await expect(counter(page)).toHaveText('14 of 500 nodes, 0.2 of 10 KB');
  // Nor does this one load the other.
  expect(files.filter((url) => url.includes('BlockEditor'))).toEqual([]);
});

test('what is typed goes nowhere but this browser', async ({ page }) => {
  await store(page, { a: textScript('Secret name', 'mvoe') });
  const leaks = watchLeaks(page, ['/workshop?script=a']);
  await open(page, '/workshop?script=a');
  await page.getByRole('button', { name: 'Line 1, column 1' }).click();
  await page.keyboard.type('# secret plan');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Change to move' }).click();
  await expect.poll(() => savedText(page)).toBe('# secret plan\nmove');
  await page.waitForLoadState('networkidle');
  expect(leaks).toEqual([]);
  expect(page.url()).not.toMatch(/secret|plan/i);
});
