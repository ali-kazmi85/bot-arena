import { describe, expect, it, vi } from 'vitest';
import { UNSEEN_KEY, Unseen } from './unseen.ts';

/** Storage that tabs share, and that can be made to fail. */
function setUp() {
  const data = new Map<string, string>();
  const state = { data, fails: false };
  const openTab = () =>
    new Unseen(() => {
      if (state.fails) throw new Error('Blocked');
      return {
        getItem: (key) => data.get(key) ?? null,
        setItem: (key, value) => void data.set(key, value),
        removeItem: (key) => void data.delete(key),
      };
    }, new EventTarget());
  return { state, openTab };
}

it('remembers how much was seen, also after a reload, and never goes back', () => {
  const { openTab, state } = setUp();
  const tab = openTab();
  expect(tab.shownOf('a')).toBeUndefined();
  tab.start('a', 0);
  expect(openTab().shownOf('a')).toBe(0);
  openTab().note('a', 12);
  tab.note('a', 5);
  tab.start('a', 5);
  expect(tab.shownOf('a')).toBe(12);
  expect(tab.all()).toEqual([{ id: 'a', shown: 12 }]);
  tab.finish('a');
  expect(openTab().shownOf('a')).toBeUndefined();
  expect(state.data.size).toBe(0);
});

it('stays finished if another window was still turning them over', () => {
  const { openTab, state } = setUp();
  const [first, second] = [openTab(), openTab()];
  first.start('a', 3);
  first.start('b', 0);
  first.finish('a');
  // The second window's next square was already on its way.
  second.note('a', 4);
  expect(first.shownOf('a')).toBeUndefined();
  expect(first.all()).toEqual([{ id: 'b', shown: 0 }]);
  first.finish('b');
  second.note('b', 1);
  expect(state.data.size).toBe(0);
});

it('remembers the last five versions', () => {
  const tab = setUp().openTab();
  for (const id of ['a', 'b', 'c', 'd', 'e', 'f']) tab.start(id, 1);
  expect(['a', 'b', 'f'].map((id) => tab.shownOf(id))).toEqual([undefined, 1, 1]);
});

it('goes on in memory if storage fails', () => {
  const { state, openTab } = setUp();
  const tab = openTab();
  const listener = vi.fn();
  const stop = tab.subscribe(listener);
  state.fails = true;
  tab.start('a', 0);
  tab.note('a', 3);
  expect(tab.shownOf('a')).toBe(3);
  expect(listener).toHaveBeenCalledTimes(2);
  stop();
  tab.finish('a');
  expect(tab.shownOf('a')).toBeUndefined();
  expect(listener).toHaveBeenCalledTimes(2);
});

describe('data that can’t be read', () => {
  const version = (id: unknown, shown: unknown) =>
    JSON.stringify({ format: 1, versions: [{ id, shown }] });
  it.each([
    '',
    'null',
    '{"format":1',
    '[]',
    '{"format":1}',
    '{"format":2,"versions":[{"id":"a","shown":1}]}',
    version('a', -1),
    version('a', 1.5),
    version('a', 1001),
    version('a', '1'),
    version('', 1),
    version('é'.repeat(101), 1),
    version(null, 1),
    JSON.stringify({ format: 1, versions: Array(6).fill({ id: 'a', shown: 1 }) }),
  ])('means that everything was seen: %s', (raw) => {
    const { state, openTab } = setUp();
    state.data.set(UNSEEN_KEY, raw);
    const tab = openTab();
    expect(tab.shownOf('a')).toBeUndefined();
    expect(tab.all()).toEqual([]);
    tab.start('a', 2);
    expect(openTab().shownOf('a')).toBe(2);
  });

  it('isn’t confused with its limits', () => {
    const { state, openTab } = setUp();
    state.data.set(UNSEEN_KEY, version('a', 1000));
    expect(openTab().shownOf('a')).toBe(1000);
  });
});

it('hears of another tab until it stops listening', () => {
  const events = new EventTarget();
  const nothing = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
  const tab = new Unseen(() => nothing, events);
  const listener = vi.fn();
  const stop = tab.subscribe(listener);
  events.dispatchEvent(new Event('storage'));
  stop();
  events.dispatchEvent(new Event('storage'));
  expect(listener).toHaveBeenCalledOnce();
});
