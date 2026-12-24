import { arena1, MAX_NODES } from '@bot-arena/contracts';
import { builtInPrograms } from '@bot-arena/script';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Content } from '../scripts/content.ts';
import { FakeBrowser } from '../scripts/fakeBrowser.ts';
import { KEY_PREFIX } from '../scripts/presence.ts';
import { newMatch, type PracticeMatch } from './match.ts';
import { KEPT, MATCH_PREFIX, type PracticeStore } from './store.ts';

const hunter: Content = { type: 'blocks', program: builtInPrograms.hunter };

function match(number = 0, scriptId = 'a', content = hunter): PracticeMatch {
  const seed = number.toString(16).padStart(6, '0');
  const made = newMatch(scriptId, { name: 'Mine', content }, { seed, opponent: 'sentry' });
  if (!made) throw new Error('The match can’t be played.');
  return made.match;
}
const times = (count: number, make: (index: number) => string) =>
  Array.from({ length: count }, (_, index) => make(index));
const addAll = (store: PracticeStore, count: number) =>
  times(count, (index) => store.add(match(index)));
const keysOf = ({ data }: FakeBrowser, prefix = MATCH_PREFIX) =>
  [...data.keys()].filter((key) => key.startsWith(prefix));

afterEach(() => {
  vi.useRealTimers();
});

it('a match is found again, also in another tab and after a reload', () => {
  const browser = new FakeBrowser();
  const { practice } = browser.openTab();
  expect(practice.last()).toBeNull();
  const id = practice.add(match(1));
  for (const store of [practice, browser.openTab().practice]) {
    expect(store.find(id)).toEqual({ match: match(1), problem: null });
    expect(store.last()).toEqual({ id, match: match(1), playedAt: expect.any(Number) as number });
    expect(store.find('other')).toEqual({ match: null, reason: 'missing' });
  }
});

it(`only the last ${KEPT} are kept, and nothing else is touched`, () => {
  const browser = new FakeBrowser();
  browser.data.set('other', 'x');
  const tabs = [browser.openTab(), browser.openTab()] as const;
  tabs[0].store.add({ name: 'Mine', content: hunter });
  const others = [...browser.data];
  const ids = times(KEPT + 3, (index) => tabs[index % 2 ? 1 : 0].practice.add(match(index)));
  const kept = ids.filter((id) => tabs[0].practice.find(id).match);
  expect(kept).toEqual(ids.slice(3));
  expect(keysOf(browser)).toHaveLength(KEPT);
  expect([...browser.data].slice(0, 2)).toEqual(others);
});

it('the newest match is the last one, even if the clock is set back', () => {
  vi.useFakeTimers({ now: 5_000_000 });
  const { practice } = new FakeBrowser().openTab();
  addAll(practice, KEPT);
  vi.setSystemTime(1000);
  const ids = [practice.add(match(100)), practice.add(match(101))];
  expect(practice.last()?.id).toBe(ids[1]);
  expect(practice.find(ids[0] ?? '').match).toEqual(match(100));
});

it('the last match of one script is found among the others', () => {
  const { practice } = new FakeBrowser().openTab();
  practice.add(match(1, 'a'));
  practice.add(match(2, 'a'));
  practice.add(match(3, 'b'));
  expect(practice.last()?.match.seed).toBe('000003');
  expect(practice.last('a')?.match.seed).toBe('000002');
  expect(practice.last('c')).toBeNull();
});

describe('when there is no room', () => {
  it('older matches make way for a new one', () => {
    const browser = new FakeBrowser();
    const { practice } = browser.openTab();
    const ids = addAll(practice, 3);
    browser.quota = [...browser.data].flat().join('').length + 10;
    const id = practice.add(match(3));
    expect(practice.find(id)).toEqual({ match: match(3), problem: null });
    expect(ids.map((old) => practice.find(old).match !== null)).toEqual([false, true, true]);
  });

  it('they make way for a script too, which is never lost to them', () => {
    const browser = new FakeBrowser();
    const { store, practice } = browser.openTab();
    const ids = addAll(practice, 3);
    browser.quota = [...browser.data].flat().join('').length + 10;
    const script = store.add({ name: 'Mine', content: hunter });
    const [saved] = store.getSnapshot().scripts;
    expect(saved).toMatchObject({ id: script, problem: null });
    expect(browser.data.has(KEY_PREFIX + script)).toBe(true);
    expect(practice.last()?.id).toBe(ids[2]);
    expect(practice.find(ids[0] ?? '').match).toBeNull();
  });

  it('a match never pushes out a script, and lasts until the page closes', () => {
    const browser = new FakeBrowser();
    const { store, practice } = browser.openTab();
    store.add({ name: 'Mine', content: hunter });
    const before = [...browser.data];
    browser.quota = before.flat().join('').length + 10;
    const id = practice.add(match(1));
    expect(practice.find(id)).toEqual({ match: match(1), problem: 'full' });
    expect(practice.last()?.id).toBe(id);
    expect([...browser.data]).toEqual(before);
    expect(browser.openTab().practice.find(id)).toEqual({ match: null, reason: 'missing' });
  });
});

it('when storage is blocked, matches last until the page closes, and only the last ones', () => {
  const browser = new FakeBrowser();
  const { practice } = browser.openTab();
  const stored = practice.add(match(50));
  browser.blocked = true;
  expect(practice.find(stored)).toEqual({ match: null, reason: 'missing' });
  const ids = addAll(practice, KEPT + 2);
  expect(practice.find(ids.at(-1) ?? '')).toEqual({
    match: match(KEPT + 1),
    problem: 'unavailable',
  });
  expect(practice.last()?.id).toBe(ids.at(-1));
  expect(ids.map((id) => practice.find(id).match !== null)).toEqual(
    ids.map((_, index) => index >= 2),
  );
  expect(practice.dropOldest()).toBe(false);
});

describe('stored data that isn’t a match', () => {
  const good = { format: 1, playedAt: 5, match: match(1) };
  const { script } = good.match;
  const sized = (count: number) => ({
    astVersion: 1,
    body: Array.from({ length: count }, (_, index) => ({ id: index + 1, type: 'move' })),
  });
  const withScript = (content: unknown) => ({
    ...good,
    match: { ...good.match, script: { ...script, content } },
  });
  const withField = (field: string, value: unknown) => ({
    ...good,
    match: { ...good.match, [field]: value },
  });
  const damaged: [string, unknown][] = [
    ['nothing', ''],
    ['half of it', JSON.stringify(good).slice(0, -1)],
    ['a number', 7],
    ['null', null],
    ['a list', [good]],
    ['no format', { ...good, format: undefined }],
    ['an older format', { ...good, format: 0 }],
    ['a format of a wrong type', { ...good, format: '1' }],
    ['no match', { ...good, match: undefined }],
    ['another field', { ...good, more: 1 }],
    ['no time', { ...good, playedAt: undefined }],
    ['a time that isn’t a whole number', { ...good, playedAt: 1.5 }],
    ['a time before all others', { ...good, playedAt: -1 }],
    ['another field in the match', withField('map', arena1)],
    ...Object.keys(good.match).map((field): [string, unknown] => [
      `no ${field}`,
      withField(field, undefined),
    ]),
    ['a seed in capitals', withField('seed', '00000A')],
    ['a seed that is too short', withField('seed', '00001')],
    ['a seed that is too long', withField('seed', '0000001')],
    ['a seed that is a number', withField('seed', 1)],
    ['an opponent by name', withField('opponent', 'Sentry')],
    ['a blank opponent', withField('opponent', '')],
    ['an opponent with far too long an ID', withField('opponent', 'x'.repeat(41))],
    ['a blank name', withField('name', ' ')],
    ['a name that is too long', withField('name', 'x'.repeat(41))],
    ['an engine version that isn’t one', withField('engineVersion', 'latest')],
    ['a checksum that is too short', withField('checksum', '1234567')],
    ['a checksum in capitals', withField('checksum', '1234567A')],
    ['a script without content', withScript(undefined)],
    ['a script of an unknown type', withScript({ type: 'html', text: '<b>' })],
    ['a script with a draft', withScript({ ...script.content, draft: {} })],
    ['a script with too many nodes', withScript({ type: 'blocks', program: sized(MAX_NODES + 1) })],
    ['far too much text', withScript({ type: 'text', text: 'x'.repeat(200_000) })],
    ['endless brackets', '['.repeat(100_000)],
  ];
  const write = (value: unknown) => {
    const browser = new FakeBrowser();
    const raw = typeof value === 'string' ? value : JSON.stringify(value);
    browser.data.set(`${MATCH_PREFIX}x`, raw);
    return { browser, practice: browser.openTab().practice };
  };

  it('is refused, one change away from data that is accepted', () => {
    expect(write(good).practice.find('x').match).toEqual(good.match);
    const most = withScript({ type: 'blocks', program: sized(MAX_NODES) });
    expect(write(most).practice.find('x').match).not.toBeNull();
    expect(write(withField('name', 'é🤖'.repeat(20))).practice.find('x').match).not.toBeNull();
  });

  it.each(damaged)('is called damaged, and is the first to go: %s', (_, value) => {
    const { browser, practice } = write(value);
    expect(practice.find('x')).toEqual({ match: null, reason: 'damaged' });
    expect(practice.last()).toBeNull();
    const ids = addAll(practice, KEPT);
    expect(keysOf(browser).sort()).toEqual(ids.map((id) => MATCH_PREFIX + id).sort());
  });

  it('is called newer if a later release wrote it', () => {
    const { practice } = write({ format: 2, playedAt: 5, other: 'x' });
    expect(practice.find('x')).toEqual({ match: null, reason: 'newer' });
    expect(practice.last()).toBeNull();
  });

  it.each(['nobody', 'constructor', 'x'.repeat(40)])(
    'is called a match without its opponent if the game has no bot %s',
    (opponent) => {
      const { practice } = write(withField('opponent', opponent));
      expect(practice.find('x')).toEqual({ match: null, reason: 'no-opponent' });
      expect(practice.last()).toBeNull();
      const isDamagedToo = { ...good, match: { ...good.match, opponent, seed: 'x' } };
      expect(write(isDamagedToo).practice.find('x')).toEqual({ match: null, reason: 'damaged' });
    },
  );
});

it('knows whether a stored match has a copy of a script, readable or not', () => {
  const browser = new FakeBrowser();
  const { practice } = browser.openTab();
  expect(practice.hasCopyOf('a')).toBe(false);
  const id = practice.add(match(1, 'a'));
  expect([practice.hasCopyOf('a'), practice.hasCopyOf('b')]).toEqual([true, false]);
  const key = MATCH_PREFIX + id;
  browser.data.set(key, (browser.data.get(key) ?? '').replace('"format":1', '"format":2'));
  expect(practice.hasCopyOf('a')).toBe(true);
  browser.data.delete(key);
  // One that is only in memory is gone with the page.
  browser.blocked = true;
  practice.add(match(2, 'a'));
  expect(practice.hasCopyOf('a')).toBe(false);
});

it('lists every match with the newest first, and those that can’t be read last', () => {
  const browser = new FakeBrowser();
  const { practice } = browser.openTab();
  expect(practice.all()).toEqual([]);
  const ids = addAll(practice, 3);
  browser.data.set(`${MATCH_PREFIX}bad`, '{');
  const all = practice.all();
  expect(all.map(({ id }) => id)).toEqual([...ids.toReversed(), 'bad']);
  expect(all.map(({ found }) => found.match?.seed)).toEqual([
    ...['000002', '000001', '000000'],
    undefined,
  ]);
  expect(practice.isAvailable()).toBe(true);
  // Blocked from now on: what is only in memory is still there.
  browser.blocked = true;
  const last = practice.add(match(9));
  expect(practice.isAvailable()).toBe(false);
  expect(practice.all().map(({ id, found }) => [id, found])).toEqual([
    [last, { match: match(9), problem: 'unavailable' }],
  ]);
});
