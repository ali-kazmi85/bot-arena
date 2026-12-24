import { builtInBots, builtInPrograms } from '@bot-arena/script';
import { describe, expect, it, vi } from 'vitest';
import { randomFrom } from '../../../../packages/script/test/helpers.ts';
import { textOf, type Content, type Script } from './content.ts';
import { makeDraft, MAX_DRAFT_NODES } from './draft.ts';
import { FakeBrowser } from './fakeBrowser.ts';
import { FORMAT, MAX_RECORD_LENGTH, writeRecord } from './record.ts';
import { startFrom } from './startFrom.ts';
import { KEY_PREFIX } from './presence.ts';
import type { SavedScript, ScriptStore } from './store.ts';

const text = (value: string): Content => ({ type: 'text', text: value });
const script = (name: string, value = 'move'): Script => ({ name, content: text(value) });
const brief = (store: ScriptStore) =>
  store.getSnapshot().scripts.map(({ name, content }) => `${name}: ${textOf(content)}`);

function find(store: ScriptStore, id: string): SavedScript {
  const found = store.getSnapshot().scripts.find((saved) => saved.id === id);
  if (!found) throw new Error(`There is no script ${id}`);
  return found;
}

/** Edits a script as the editor that has it open would. */
function edit(store: ScriptStore, id: string, value: string) {
  store.save(id, find(store, id).version, text(value));
}

describe('scripts', () => {
  it('are all there on a new visit, as they were left', () => {
    const browser = new FakeBrowser();
    const { store } = browser.openTab();
    const a = store.add(script('Mine', '# first é 🤖\r\nmvoe'));
    store.add({ name: 'Blocks', content: { type: 'blocks', program: builtInPrograms.hunter } });
    edit(store, a, 'shoot');
    store.rename(a, 'Yours');

    const visit = browser.openTab().store.getSnapshot();
    expect(visit).toEqual({ ...store.getSnapshot(), scripts: expect.any(Array) as unknown });
    expect(visit.scripts.map(({ name, content }) => ({ name, content }))).toEqual([
      { name: 'Blocks', content: { type: 'blocks', program: builtInPrograms.hunter } },
      { name: 'Yours', content: text('shoot') },
    ]);
  });

  it('never replace one another, even if a random ID comes up again', () => {
    const browser = new FakeBrowser();
    const ids = ['a', 'a', 'b', 'b', 'a', 'x', 'c'];
    browser.data.set(`${KEY_PREFIX}x`, 'damaged');
    const { store } = browser.openTab(() => ids.shift() ?? 'none');
    // Another tab takes “b”, and this one hasn't heard of it.
    browser.delay = true;
    store.add(script('One', '1'));
    browser.data.set(`${KEY_PREFIX}b`, writeRecord(script('Other', '2')));
    expect(store.add(script('One', '3'))).toBe('c');
    store.refresh();
    expect(brief(store)).toEqual(['One: 1', 'One 2: 3', 'Other: 2']);
    expect(store.getSnapshot().unreadable).toHaveLength(1);
  });

  it('get a number if the name is taken by one of the same type', () => {
    const { store } = new FakeBrowser().openTab();
    store.add(script('Hunter'));
    store.add(script('hunter'));
    store.add({ name: 'Hunter', content: { type: 'blocks', program: builtInPrograms.hunter } });
    expect(store.getSnapshot().scripts.map(({ name }) => name)).toEqual([
      'Hunter',
      'Hunter',
      'hunter 2',
    ]);
  });

  it('are gone from storage once deleted, and only they are', () => {
    const browser = new FakeBrowser();
    const { store } = browser.openTab();
    const a = store.add(script('A'));
    store.add(script('B'));
    browser.data.set('theme', 'dark');
    expect(store.delete(a)).toBe(true);
    expect(brief(store)).toEqual(['B: move']);
    expect(store.getSnapshot().removed.size).toBe(0);
    expect(brief(browser.openTab().store)).toEqual(['B: move']);
    expect(browser.data.size).toBe(2);
  });
});

describe('starting from a built-in bot', () => {
  it.each(builtInBots)('opens $name as it ships, and doesn’t pile up copies', (bot) => {
    const browser = new FakeBrowser();
    const { store } = browser.openTab();
    for (const type of ['blocks', 'text'] as const) {
      const id = startFrom(store, bot, type);
      const { name, content } = find(store, id);
      expect([name, content.type, textOf(content)]).toEqual([bot.name, type, bot.text]);
      expect(startFrom(store, bot, type)).toBe(id);
      expect(startFrom(browser.openTab().store, bot, type)).toBe(id);
    }
    expect(browser.data.size).toBe(2);
  });

  it('leaves a copy that was edited or renamed alone', () => {
    const { store } = new FakeBrowser().openTab();
    const [bot] = builtInBots;
    const edited = startFrom(store, bot, 'text');
    edit(store, edited, 'shoot');
    const second = startFrom(store, bot, 'text');
    expect(find(store, second).name).toBe('Charger 2');
    expect(startFrom(store, bot, 'text')).toBe(second);
    store.rename(second, 'Mine');
    const third = startFrom(store, bot, 'text');
    expect(new Set([edited, second, third]).size).toBe(3);
    expect(textOf(find(store, edited).content)).toBe('shoot');
    expect(find(store, second).name).toBe('Mine');
  });

  it('finds the copy another tab made while this one wasn’t listening', () => {
    const browser = new FakeBrowser();
    const { store, stop } = browser.openTab();
    stop();
    const id = startFrom(browser.openTab().store, builtInBots[0], 'blocks');
    expect(startFrom(store, builtInBots[0], 'blocks')).toBe(id);
  });
});

describe('data that can’t be read', () => {
  const damaged = `${KEY_PREFIX}bad`;
  const newer = JSON.stringify({ format: FORMAT + 1, name: 'Later', parts: [] });

  it('is kept and listed, and other scripts still work', () => {
    const browser = new FakeBrowser();
    browser.openTab().store.add(script('Fine'));
    browser.data.set(damaged, '{"format":1,"name":"Broken"');
    browser.data.set(`${KEY_PREFIX}later`, newer);
    browser.data.set(KEY_PREFIX, '');
    browser.data.set('other-app', '{');
    const before = [damaged, `${KEY_PREFIX}later`, KEY_PREFIX].map((key) => browser.data.get(key));

    const { store } = browser.openTab();
    const id = store.add(script('New'));
    edit(store, id, 'shoot');
    store.delete(id);
    expect(brief(store)).toEqual(['Fine: move']);
    expect(store.getSnapshot().unreadable).toEqual([
      { id: 'bad', raw: '{"format":1,"name":"Broken"', reason: 'damaged', name: null },
      { id: 'later', raw: newer, reason: 'newer', name: 'Later' },
      { id: '', raw: '', reason: 'damaged', name: null },
    ]);
    const after = [damaged, `${KEY_PREFIX}later`, KEY_PREFIX].map((key) => browser.data.get(key));
    expect(after).toEqual(before);
  });

  it('is deleted only if the player saw that data', () => {
    const browser = new FakeBrowser();
    browser.data.set(damaged, 'x');
    const { store } = browser.openTab();
    const [shown] = store.getSnapshot().unreadable;
    if (!shown) throw new Error('nothing is listed');
    browser.data.set(damaged, writeRecord(script('Repaired')));
    expect(store.deleteUnreadable(shown)).toBe(true);
    expect(browser.data.has(damaged)).toBe(true);
    expect(brief(store)).toEqual(['Repaired: move']);

    browser.write(damaged, 'x');
    browser.blocked = true;
    expect(store.deleteUnreadable(shown)).toBe(false);
    browser.blocked = false;
    expect(store.getSnapshot().unreadable).toHaveLength(1);
    expect(store.deleteUnreadable(shown)).toBe(true);
    expect(store.getSnapshot().unreadable).toEqual([]);
    expect(browser.data.has(damaged)).toBe(false);
  });
});

describe('when storage fails', () => {
  it('full storage keeps the change in the tab and says so, until there is room', () => {
    const browser = new FakeBrowser();
    const { store } = browser.openTab();
    const a = store.add(script('A', 'x'.repeat(1000)));
    const b = store.add(script('B', 'old'));
    browser.quota = [...browser.data].flat().join('').length;

    edit(store, b, 'new and longer');
    const c = store.add(script('C'));
    expect([b, c].map((id) => find(store, id).problem)).toEqual(['full', 'full']);
    expect(find(store, a).problem).toBeNull();
    expect(textOf(find(store, b).content)).toBe('new and longer');
    expect(brief(browser.openTab().store)[1]).toBe('B: old');

    expect(store.delete(a)).toBe(true);
    expect(store.getSnapshot().scripts.map(({ problem }) => problem)).toEqual([null, null]);
    expect(brief(browser.openTab().store)).toEqual(['B: new and longer', 'C: move']);
  });

  it('room made by another tab is used too', () => {
    const browser = new FakeBrowser();
    const { store } = browser.openTab();
    const a = store.add(script('A', 'x'.repeat(1000)));
    browser.quota = 1100;
    const b = store.add(script('B', 'y'.repeat(100)));
    expect(find(store, b).problem).toBe('full');
    browser.openTab().store.delete(a);
    expect(find(store, b).problem).toBeNull();
    expect(brief(browser.openTab().store)).toHaveLength(1);
  });

  it.each([
    ['throws', () => undefined],
    ['is missing', () => null],
  ])('storage that %s still lets the player work', (_, missing) => {
    const browser = new FakeBrowser();
    browser.blocked = true;
    const { store } = browser.openTab();
    const inner = store as unknown as { getStorage: () => Storage | null };
    const real = inner.getStorage;
    if (missing() === null) inner.getStorage = () => null;

    store.refresh();
    expect(store.getSnapshot().available).toBe(false);
    const id = startFrom(store, builtInBots[0], 'text');
    edit(store, id, 'shoot');
    store.rename(id, 'Mine');
    expect(find(store, id)).toMatchObject({ name: 'Mine', problem: 'unavailable' });
    expect(textOf(find(store, id).content)).toBe('shoot');

    inner.getStorage = real;
    browser.blocked = false;
    store.refresh();
    expect(store.getSnapshot().available).toBe(true);
    expect(find(store, id).problem).toBeNull();
    expect(brief(browser.openTab().store)).toEqual(['Mine: shoot']);
  });

  it('a script that can’t be deleted stays, but one that was never stored goes', () => {
    const browser = new FakeBrowser();
    const { store } = browser.openTab();
    const stored = store.add(script('Stored'));
    browser.blocked = true;
    const loose = store.add(script('Loose'));
    expect(store.delete(stored)).toBe(false);
    expect(store.delete(loose)).toBe(true);
    expect(brief(store)).toEqual(['Stored: move']);
  });

  it('a script that is too big to read back isn’t stored', () => {
    const browser = new FakeBrowser();
    const { store } = browser.openTab();
    const id = store.add(script('A', 'small'));
    edit(store, id, 'x'.repeat(MAX_RECORD_LENGTH));
    expect(find(store, id).problem).toBe('too-big');
    expect(brief(browser.openTab().store)).toEqual(['A: small']);
    edit(store, id, 'smaller');
    expect(find(store, id).problem).toBeNull();
  });

  it('blocks with a draft that is too big to read back aren’t stored', () => {
    const browser = new FakeBrowser();
    const { store } = browser.openTab();
    const program = builtInPrograms.sentry;
    const id = store.add({ name: 'A', content: { type: 'blocks', program } });
    const moves = (count: number) => {
      const body = Array.from({ length: count }, () => ({ type: 'move' as const }));
      const draft = makeDraft([{ x: 0, y: 0, body }]);
      store.save(id, find(store, id).version, { type: 'blocks', program, draft });
    };
    moves(MAX_DRAFT_NODES);
    expect(find(store, id).problem).toBeNull();
    const before = browser.data.get(KEY_PREFIX + id);
    moves(MAX_DRAFT_NODES + 1);
    expect(find(store, id).problem).toBe('too-big');
    expect(browser.data.get(KEY_PREFIX + id)).toBe(before);
    moves(1);
    expect(find(store, id).problem).toBeNull();
  });

  it('storage that can’t be read isn’t written to', () => {
    const browser = new FakeBrowser();
    const { store } = browser.openTab();
    const id = store.add(script('A', 'mine'));
    browser.data.set(KEY_PREFIX + id, writeRecord(script('A', 'theirs')));
    const inner = store as unknown as { getStorage: () => Storage };
    const real = inner.getStorage;
    inner.getStorage = () => {
      const storage = real();
      storage.getItem = () => {
        throw new Error('disk error');
      };
      return storage;
    };
    edit(store, id, 'new');
    expect(find(store, id).problem).toBe('unavailable');
    expect(brief(browser.openTab().store)).toEqual(['A: theirs']);
    inner.getStorage = real;
    store.refresh();
    expect(brief(store)).toEqual(['A: theirs', 'A 2: new']);
  });
});

describe('two tabs', () => {
  function twoTabs() {
    const browser = new FakeBrowser();
    const [a, b] = [browser.openTab().store, browser.openTab().store];
    const id = a.add(script('Bot', 'old'));
    return { browser, a, b, id };
  }

  it('show each other’s changes, and each keeps its place while it does the editing', () => {
    const { a, b, id } = twoTabs();
    const [mine, theirs] = [find(a, id).version, find(b, id).version];
    edit(a, id, 'new');
    a.rename(id, 'Renamed');
    expect(brief(b)).toEqual(['Renamed: new']);
    expect(find(a, id).version).toBe(mine);
    expect(find(b, id).version).not.toBe(theirs);
  });

  it('a new name in one keeps the other’s editor and text', () => {
    const { browser, a, b, id } = twoTabs();
    const { version } = find(a, id);
    browser.delay = true;
    b.rename(id, 'Renamed');
    edit(a, id, 'new');
    expect(find(a, id).version).toBe(version);
    a.rename(id, 'Again');
    b.refresh();
    expect([brief(a), brief(b)]).toEqual([['Again: new'], ['Again: new']]);
  });

  it('a change based on an old version goes to a copy', () => {
    const { browser, a, b, id } = twoTabs();
    browser.delay = true;
    const { version } = find(b, id);
    edit(a, id, 'from a');
    b.save(id, version, text('from b'));
    const { copyId } = find(b, id);
    expect(brief(b)).toEqual(['Bot: from a', 'Bot 2: from b']);
    // An editor that is still finishing goes on in the same copy.
    b.save(id, version, text('from b, more'));
    expect(brief(browser.openTab().store)).toEqual(['Bot: from a', 'Bot 2: from b, more']);
    expect(find(b, id).copyId).toBe(copyId);
    // The editor that opens the new version changes that one.
    edit(b, id, 'agreed');
    a.refresh();
    expect(brief(a)).toEqual(['Bot: agreed', 'Bot 2: from b, more']);
  });

  it('the same change in both makes no copy', () => {
    const { browser, a, b, id } = twoTabs();
    browser.delay = true;
    const { version } = find(b, id);
    edit(a, id, 'same');
    b.save(id, version, text('same'));
    expect(brief(b)).toEqual(['Bot: same']);
    expect(find(b, id).copyId).toBeNull();
  });

  it('a change that couldn’t be stored goes to a copy once the other tab changes the script', () => {
    const { browser, a, b, id } = twoTabs();
    browser.quota = 0;
    edit(b, id, 'from b');
    b.rename(id, 'New name');
    expect(find(b, id).problem).toBe('full');
    browser.quota = 5_000_000;
    edit(a, id, 'from a');
    expect(brief(b)).toEqual(['New name: from a', 'New name 2: from b']);
    expect(find(b, id).copyId).not.toBeNull();
    expect(brief(browser.openTab().store)).toEqual(['New name: from a', 'New name 2: from b']);
  });

  it.each(['deleted', 'damaged', 'cleared'])('a script %s in one stays in the other', (how) => {
    const { browser, a, b, id } = twoTabs();
    if (how === 'deleted') a.delete(id);
    else if (how === 'damaged') browser.write(KEY_PREFIX + id, '{');
    else browser.clear();
    expect(b.getSnapshot().scripts).toEqual([]);
    expect(b.getSnapshot().removed.get(id)).toMatchObject(script('Bot', 'old'));

    b.save(id, 0, text('still typing'));
    expect(browser.data.has(KEY_PREFIX + id)).toBe(how === 'damaged');
    const restored = b.restore(id);
    expect(restored).not.toBe(id);
    expect(brief(b)).toEqual(['Bot: still typing']);
    expect(b.getSnapshot().removed.size).toBe(0);
    expect(b.restore(id)).toBeNull();
    expect(b.getSnapshot().unreadable).toHaveLength(how === 'damaged' ? 1 : 0);
  });

  it('a deletion that wasn’t heard of yet isn’t undone by a change', () => {
    const { browser, a, b, id } = twoTabs();
    browser.delay = true;
    a.delete(id);
    edit(b, id, 'new');
    expect(browser.data.size).toBe(0);
    expect(b.getSnapshot().removed.get(id)).toMatchObject(script('Bot', 'new'));
  });
});

it('listens only while something is subscribed, and catches up after', () => {
  const browser = new FakeBrowser();
  const { store, events, stop } = browser.openTab();
  const listener = vi.fn();
  const stopSecond = store.subscribe(listener);
  stop();
  browser.write(`${KEY_PREFIX}a`, writeRecord(script('A')));
  expect(listener).toHaveBeenCalledOnce();
  browser.write('other-app', 'x');
  expect(brief(store)).toEqual(['A: move']);

  stopSecond();
  const calls = listener.mock.calls.length;
  browser.write(`${KEY_PREFIX}b`, writeRecord(script('B')));
  events.dispatchEvent(new Event('pageshow'));
  expect(brief(store)).toEqual(['A: move']);
  expect(listener).toHaveBeenCalledTimes(calls);

  store.subscribe(listener);
  expect(brief(store)).toEqual(['A: move', 'B: move']);
  // A page that was frozen in the browser's cache heard nothing.
  browser.data.delete(`${KEY_PREFIX}a`);
  events.dispatchEvent(new Event('pageshow'));
  expect(brief(store)).toEqual(['B: move']);
});

it('loses no change in any order of edits, renames, deletions, failures and late events', () => {
  for (let seed = 0; seed < 300; seed += 1) {
    const random = randomFrom(seed);
    const browser = new FakeBrowser();
    browser.delay = true;
    const tabs = [browser.openTab().store, browser.openTab().store, browser.openTab().store];
    interface Editor {
      store: ScriptStore;
      id: string;
      version: number;
      text: string;
    }
    /** At most one for each tab. */
    let editors: Editor[] = [];
    /** Every text that nobody replaced or deleted. */
    const latest = new Set<string>();
    let texts = 0;
    const log: string[] = [];

    for (let step = 0; step < 40; step += 1) {
      const tab = random(tabs.length);
      const store = tabs[tab];
      if (!store) continue;
      const { scripts } = store.getSnapshot();
      const chosen = scripts[random(Math.max(1, scripts.length))];
      const action = random(9);
      texts += 1;
      const value = `text${texts}`;
      log.push(`${tab} does ${action} with ${chosen?.id ?? 'nothing'}, ${value}`);
      if (action === 0 || !chosen) {
        store.add(script('Bot', value));
        latest.add(value);
      } else if (action === 1) {
        const { id, version, content } = chosen;
        editors = editors.filter((editor) => editor.store !== store);
        editors.push({ store, id, version, text: textOf(content) });
      } else if (action === 2 || action === 3 || action === 4) {
        // An editor can be behind its own tab, if it was about to be replaced.
        const editor = editors[random(Math.max(1, editors.length))];
        if (!editor) continue;
        log.push(`the editor of ${editor.id} had ${editor.text}`);
        editor.store.save(editor.id, editor.version, text(value));
        latest.delete(editor.text);
        latest.add(value);
        editor.text = value;
      } else if (action === 5) store.rename(chosen.id, `Name ${step}`);
      else if (action === 6) {
        const raw = browser.data.get(KEY_PREFIX + chosen.id);
        // Scripts are deleted from the list, where this tab has no editor open.
        editors = editors.filter((editor) => editor.store !== store || editor.id !== chosen.id);
        latest.delete(textOf(chosen.content));
        if (raw && store.delete(chosen.id)) {
          latest.delete((JSON.parse(raw) as { content: { text: string } }).content.text);
        }
      } else if (action === 7) browser.quota = random(2) ? 5_000_000 : 300;
      else
        for (let left = random(4); left > 0; left -= 1) {
          browser.deliver(tab, random(Math.max(1, browser.waiting(tab))));
        }

      const kept = new Set(
        tabs.flatMap((each) => {
          const snapshot = each.getSnapshot();
          return [...snapshot.scripts, ...snapshot.removed.values()].map(({ content }) =>
            textOf(content),
          );
        }),
      );
      for (const raw of browser.data.values()) {
        kept.add((JSON.parse(raw) as { content: { text: string } }).content.text);
      }
      expect(
        [...latest].filter((each) => !kept.has(each)),
        log.join('\n'),
      ).toEqual([]);
    }

    // With room and every event delivered, all tabs show exactly what is stored.
    browser.quota = 5_000_000;
    for (let round = 0; round < 3; round += 1) for (const store of tabs) store.refresh();
    const stored = brief(browser.openTab().store).sort();
    for (const store of tabs) expect(brief(store).sort()).toEqual(stored);
  }
});
