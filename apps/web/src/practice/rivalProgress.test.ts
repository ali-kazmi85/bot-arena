import { builtInPrograms } from '@bot-arena/script';
import { rivals } from '@bot-arena/script/rivals';
import { describe, expect, it, vi } from 'vitest';
import { FakeBrowser } from '../scripts/fakeBrowser.ts';
import { firstOpponent } from './firstOpponent.ts';
import { newMatch } from './match.ts';
import { isUnlocked, ladderOf, nextRival, PROGRESS_KEY } from './rivalProgress.ts';
import { STARTS } from './startTest.ts';

const statuses = (...beaten: string[]) => ladderOf(new Set(beaten)).map(({ status }) => status);

describe('the ladder', () => {
  it('opens each rival once all before it are beaten', () => {
    expect(statuses()).toEqual(['open', 'locked', 'locked']);
    expect(statuses('patrol')).toEqual(['beaten', 'open', 'locked']);
    expect(statuses('patrol', 'collector')).toEqual(['beaten', 'beaten', 'open']);
    expect(statuses('patrol', 'collector', 'prowler')).toEqual(['beaten', 'beaten', 'beaten']);
  });

  it('copes with progress that has a gap or a rival of another release', () => {
    expect(statuses('collector')).toEqual(['open', 'beaten', 'locked']);
    expect(statuses('later')).toEqual(['open', 'locked', 'locked']);
  });

  it('names the next rival until all are beaten', () => {
    expect(nextRival(new Set())?.id).toBe('patrol');
    expect(nextRival(new Set(['patrol']))?.id).toBe('collector');
    expect(nextRival(new Set(rivals.map(({ id }) => id)))).toBeUndefined();
  });

  it('locks no built-in bot', () => {
    expect(isUnlocked('hunter', new Set())).toBe(true);
    expect(isUnlocked('patrol', new Set())).toBe(true);
    expect(isUnlocked('prowler', new Set(['patrol']))).toBe(false);
  });
});

describe('progress', () => {
  it('is there after a reload and in another tab, which hears of it', () => {
    const browser = new FakeBrowser();
    const [first, second] = [browser.openTab().progress, browser.openTab().progress];
    const heard = [vi.fn(), vi.fn()] as const;
    first.subscribe(heard[0]);
    const stop = second.subscribe(heard[1]);
    expect(first.beat('patrol')).toBe(true);
    expect(heard[0]).toHaveBeenCalledOnce();
    expect(heard[1]).toHaveBeenCalledOnce();
    expect([...second.getSnapshot()]).toEqual(['patrol']);
    expect(second.getSnapshot()).toBe(second.getSnapshot());
    stop();
    second.beat('collector');
    expect(heard[1]).toHaveBeenCalledOnce();
    // Neither tab undoes what the other one did.
    first.beat('patrol');
    expect([...browser.openTab().progress.getSnapshot()].sort()).toEqual(['collector', 'patrol']);
  });

  it('keeps rivals that only another release knows', () => {
    const browser = new FakeBrowser();
    browser.data.set(PROGRESS_KEY, '{"format":1,"beaten":["later"]}');
    const { progress } = browser.openTab();
    progress.beat('patrol');
    expect(JSON.parse(browser.data.get(PROGRESS_KEY) ?? '')).toEqual({
      ...{ format: 1, beaten: ['later', 'patrol'] },
    });
  });

  it.each([
    ['nothing', ''],
    ['no JSON', '{"format":1'],
    ['null', 'null'],
    ['a list', '["patrol"]'],
    ['no format', '{"beaten":["patrol"]}'],
    ['another format', '{"format":2,"beaten":["patrol"]}'],
    ['no list', '{"format":1}'],
    ['a string for the list', '{"format":1,"beaten":"patrol"}'],
    ['a number in it', '{"format":1,"beaten":["patrol",7]}'],
    ['a blank ID', '{"format":1,"beaten":["patrol"," "]}'],
    ['an ID that isn’t ASCII', '{"format":1,"beaten":["patrol","é🤖"]}'],
    ['an ID that is too long', `{"format":1,"beaten":["patrol","${'x'.repeat(41)}"]}`],
    ['too many', JSON.stringify({ format: 1, beaten: Array(101).fill('patrol') })],
  ])('counts as none if it’s damaged, and starts again: %s', (_, raw) => {
    const browser = new FakeBrowser();
    browser.data.set(PROGRESS_KEY, raw);
    const { progress } = browser.openTab();
    expect(progress.getSnapshot().size).toBe(0);
    expect(progress.beat('patrol')).toBe(true);
    expect([...browser.openTab().progress.getSnapshot()]).toEqual(['patrol']);
  });

  it('accepts its limits, and fields that it doesn’t know', () => {
    const browser = new FakeBrowser();
    const beaten = ['patrol', 'x'.repeat(40), ...Array<string>(98).fill('a')];
    browser.data.set(PROGRESS_KEY, JSON.stringify({ format: 1, beaten, other: 1 }));
    expect(browser.openTab().progress.getSnapshot().has('patrol')).toBe(true);
  });

  it.each([
    ['blocked', (browser: FakeBrowser) => (browser.blocked = true)],
    ['full', (browser: FakeBrowser) => (browser.quota = 0)],
  ])('lasts as long as the page if storage is %s', (_, fail) => {
    const browser = new FakeBrowser();
    fail(browser);
    const { progress } = browser.openTab();
    expect(progress.beat('patrol')).toBe(false);
    expect(progress.beat('collector')).toBe(false);
    expect([...progress.getSnapshot()]).toEqual(['patrol', 'collector']);
    expect(progress.hasUnsaved()).toBe(true);
    browser.blocked = false;
    browser.quota = 1000;
    expect(browser.openTab().progress.getSnapshot().size).toBe(0);
    expect(progress.beat('prowler')).toBe(true);
    expect(progress.hasUnsaved()).toBe(false);
    expect(browser.openTab().progress.getSnapshot().size).toBe(3);
  });
});

describe('progress in nearly full storage', () => {
  const content = { type: 'blocks', program: builtInPrograms.hunter } as const;
  const script = { name: 'Mine', content };
  const seeds = Array.from({ length: STARTS }, (_, index) => `00000${index}`);
  const played = newMatch('a', script, { opponent: 'patrol', seed: '000001' });
  if (!played) throw new Error('The match can’t be played.');
  const { seed, checksum, ...shared } = played.match;
  const starts = seeds.map((one) => ({
    ...{ seed: one, checksum, outcome: 'win' as const, reason: 'destroyed' as const, turns: 9 },
  }));
  const full = () => {
    const browser = new FakeBrowser();
    const tab = browser.openTab();
    const close = () => (browser.quota = [...browser.data].flat().join('').length);
    return { browser, close, ...tab };
  };
  const challenge = { ...shared, opponent: 'patrol' as const, starts, shown: STARTS };

  it('takes the room of a test, then of an older challenge, then of a match', () => {
    const { browser, close, practice, tests, challenges, progress, store } = full();
    store.add(script);
    practice.add({ ...shared, seed, checksum });
    challenges.add(challenge);
    const last = challenges.add(challenge);
    tests.add({ ...shared, starts });
    const left = () => [tests, challenges, practice].map((kept) => kept.all().length);
    const forget = () => {
      browser.data.delete(PROGRESS_KEY);
      close();
      return progress.beat('patrol');
    };
    expect(left()).toEqual([1, 2, 1]);
    expect([forget(), left()]).toEqual([true, [0, 2, 1]]);
    expect([forget(), left()]).toEqual([true, [0, 1, 1]]);
    expect([forget(), left()]).toEqual([true, [0, 1, 0]]);
    expect([...browser.openTab().progress.getSnapshot()]).toEqual(['patrol']);
    // The last challenge is on the screen, and a script is never lost to this.
    expect(forget()).toBe(false);
    expect(progress.hasUnsaved()).toBe(true);
    expect(challenges.last()?.id).toBe(last);
    expect(store.getSnapshot().scripts).toHaveLength(1);
  });
});

describe('the first opponent', () => {
  const none = new Set<string>();
  it('is Charger for a new player, but not for a Charger', () => {
    expect(firstOpponent({ name: 'Hunter', text: 'x' }, undefined, none)).toBe('charger');
    expect(firstOpponent({ name: 'Charger 2', text: 'x' }, undefined, none)).toBe('sentry');
    expect(firstOpponent({ name: 'Chargers' }, undefined, none)).toBe('charger');
  });

  it('is the last one for a returning player, whatever their bot is', () => {
    expect(firstOpponent({ name: 'Charger' }, 'charger', none)).toBe('charger');
    expect(firstOpponent({ name: 'Mine' }, 'hunter', none)).toBe('hunter');
    expect(firstOpponent({ name: 'Mine' }, 'patrol', none)).toBe('patrol');
  });

  it('is never a rival that is locked', () => {
    expect(firstOpponent({ name: 'Mine' }, 'prowler', none)).toBe('charger');
  });
});
