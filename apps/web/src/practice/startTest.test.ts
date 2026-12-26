import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { arena1 } from '@bot-arena/contracts';
import { playMatch } from '@bot-arena/engine';
import { builtInBots, builtInPrograms } from '@bot-arena/script';
import { countText } from '../ranked/words.ts';
import type { Content } from '../scripts/content.ts';
import { FakeBrowser } from '../scripts/fakeBrowser.ts';
import { beforeIn } from './beforeIn.ts';
import { newMatch, outcomeOf, playAgain } from './match.ts';
import { newSeeds } from './seed.ts';
import {
  countOf,
  findBefore,
  matchOf,
  playStarts,
  seedsOf,
  STARTS,
  startTestSchema,
  type StartTest,
} from './startTest.ts';
import { KEPT, MATCH_PREFIX, TEST_PREFIX } from './store.ts';
import { findWatched, idInTest } from './watched.ts';

const text = (typed: string): Content => ({ type: 'text', text: typed });
const hunter = text(builtInBots[2].text);
const seedOf = (number: number) => number.toString(16).padStart(6, '0');
const seedsFrom = (first: number) =>
  Array.from({ length: STARTS }, (_, index) => seedOf(first + index));

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

function play(
  content = hunter,
  { seeds = seedsFrom(1), opponent = 'sentry' as const, id = 'a' } = {},
) {
  const onDone = vi.fn<(test: StartTest | null) => void>();
  const stop = playStarts(id, { name: 'Mine', content }, { opponent, seeds }, onDone);
  return { onDone, stop };
}
function testOf(...how: Parameters<typeof play>): StartTest {
  const { onDone } = play(...how);
  vi.runAllTimers();
  const test = onDone.mock.lastCall?.[0];
  if (!test) throw new Error('The test can’t be played.');
  return test;
}

describe('a test of ten starts', () => {
  for (const { id } of builtInBots) {
    it(`counts what the replays against ${id} say, and plays each seed once`, () => {
      const seeds = seedsFrom(1);
      const onDone = vi.fn<(test: StartTest | null) => void>();
      playStarts('a', { name: 'Mine', content: hunter }, { opponent: id, seeds }, onDone);
      vi.runAllTimers();
      expect(onDone).toHaveBeenCalledOnce();
      const test = onDone.mock.lastCall?.[0];
      if (!test) throw new Error('The test can’t be played.');
      expect(seedsOf(test)).toEqual(seeds);
      const count = { win: 0, draw: 0, loss: 0 };
      for (const [index, start] of test.starts.entries()) {
        const match = matchOf(test, index);
        const result = match && playAgain(match)?.log.result;
        if (!result) throw new Error('The match can’t be watched.');
        count[outcomeOf(result)] += 1;
        const { outcome, reason, turns } = start;
        expect({ outcome, reason, turns }).toEqual({
          ...{ outcome: outcomeOf(result), reason: result.reason, turns: result.turns },
        });
        // The same as a match that the player runs from that start.
        const alone = newMatch('a', { name: 'Mine', content: hunter }, match);
        expect(alone?.match).toEqual(match);
      }
      expect(countOf(test)).toEqual(count);
      if (id !== 'hunter') expect(Math.min(...Object.values(count))).toBeGreaterThan(0);
      expect(startTestSchema.parse(JSON.parse(JSON.stringify(test)))).toEqual(test);
      expect(matchOf(test, STARTS)).toBeNull();
    });
  }

  it('leaves time between the matches, and none are played once it’s stopped', () => {
    const { onDone, stop } = play();
    expect(vi.getTimerCount()).toBe(1);
    for (let match = 1; match < STARTS; match += 1) {
      vi.advanceTimersToNextTimer();
      expect(vi.getTimerCount()).toBe(1);
    }
    stop();
    expect(vi.getTimerCount()).toBe(0);
    vi.runAllTimers();
    expect(onDone).not.toHaveBeenCalled();
  });

  it.each(['', '# later', 'mvoe'])('says that the script %j can’t run', (typed) => {
    const { onDone } = play(text(typed));
    vi.runAllTimers();
    expect(onDone.mock.calls).toEqual([[null]]);
  });

  it('has seeds that are all different, and none of those before', () => {
    const before = newSeeds(STARTS);
    const seeds = newSeeds(200, before);
    expect(new Set([...seeds, ...before]).size).toBe(200 + STARTS);
    expect(seeds.every((seed) => /^[\da-f]{6}$/.test(seed))).toBe(true);
  });
});

it.each([
  [{ win: 10, draw: 0, loss: 0 }, '10 wins, 0 draws, 0 losses'],
  [{ win: 1, draw: 1, loss: 8 }, '1 win, 1 draw, 8 losses'],
  [{ win: 0, draw: 9, loss: 1 }, '0 wins, 9 draws, 1 loss'],
])('%j is written as “%s”', (count, expected) => {
  expect(countText(count)).toBe(expected);
});

it('a start is the same for bot B, with the arena turned around', () => {
  const scripts = { A: builtInPrograms.sentry, B: builtInPrograms.sentry };
  const turned = ({ x, y }: { x: number; y: number }) => `${11 - x},${11 - y}`;
  const cell = ({ x, y }: { x: number; y: number }) => `${x},${y}`;
  const opposite = { north: 'south', east: 'west', south: 'north', west: 'east' };
  expect(arena1.walls.map(turned).sort()).toEqual(arena1.walls.map(cell).sort());
  for (const seed of newSeeds(200)) {
    const { bots, pickups } = playMatch({ map: arena1, seed, scripts }).log.initialState;
    expect(turned(bots[0])).toBe(cell(bots[1]));
    expect(opposite[bots[0].facing]).toBe(bots[1].facing);
    expect(pickups.map(turned).sort()).toEqual(pickups.map(cell).sort());
  }
});

describe('in storage', () => {
  const keysOf = ({ data }: FakeBrowser, prefix: string) =>
    [...data.keys()].filter((key) => key.startsWith(prefix));

  it(`the last ${KEPT} tests are kept, beside the matches that were run alone`, () => {
    const browser = new FakeBrowser();
    const { tests, practice } = browser.openTab();
    const match = matchOf(testOf(), 0);
    if (!match) throw new Error('There is no match.');
    for (let count = 0; count < KEPT; count += 1) practice.add(match);
    const matches = keysOf(browser, MATCH_PREFIX);
    const ids = Array.from({ length: KEPT + 2 }, (_, index) =>
      tests.keep(testOf(hunter, { seeds: seedsFrom(100 * index) })),
    );
    expect(ids.map((id) => browser.openTab().tests.find(id).match !== null)).toEqual(
      ids.map((_, index) => index >= 2),
    );
    expect(keysOf(browser, MATCH_PREFIX)).toEqual(matches);
  });

  it('the same test again keeps its place, and any other is a new one', () => {
    const { tests } = new FakeBrowser().openTab();
    const id = tests.keep(testOf());
    expect(tests.keep(testOf())).toBe(id);
    const ids = [
      id,
      tests.keep(testOf(text('shoot'))),
      tests.keep(testOf()),
      tests.keep(testOf(hunter, { seeds: seedsFrom(50) })),
      tests.keep(testOf(hunter, { id: 'b' })),
      tests.keep({ ...testOf(hunter, { id: 'b' }), name: 'Renamed' }),
    ];
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('the version before is found by its starts, its opponent and its script', () => {
    const { tests } = new FakeBrowser().openTab();
    const old = tests.keep(testOf(text('shoot')));
    tests.keep(testOf(text('move'), { id: 'b' }));
    tests.keep(testOf(text('move'), { seeds: seedsFrom(50) }));
    const id = tests.keep(testOf());
    expect(beforeIn(tests, id)).toEqual(tests.find(old).match);
    expect(beforeIn(tests, old)).toBeNull();
    expect(beforeIn(tests, 'nothing')).toBeNull();
    // The nearest one, and not one that says the same.
    tests.keep(testOf(text('move')));
    const last = tests.keep(testOf(text('move # again')));
    expect(beforeIn(tests, last)?.script.content).toEqual(text('move'));
    // One by the rules of another version says nothing about what the script's change did.
    const byOldRules = { ...testOf(text('shoot'), { id: 'c' }), engineVersion: '1.0.0' };
    tests.keep(byOldRules);
    expect(beforeIn(tests, tests.keep(testOf(hunter, { id: 'c' })))).toBeNull();
  });

  it('the version before is looked for one match at a time, until it’s stopped', () => {
    const [test, before] = [testOf(), testOf(text('shoot'))];
    const onDone = vi.fn();
    findBefore(test, [before], onDone);
    for (let match = 1; match <= 2 * STARTS; match += 1) {
      expect(onDone).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(1);
      vi.advanceTimersToNextTimer();
    }
    expect(vi.getTimerCount()).toBe(0);
    expect(onDone.mock.calls).toEqual([[before]]);

    for (const steps of [0, 1, STARTS, 2 * STARTS - 1]) {
      onDone.mockClear();
      const stop = findBefore(test, [before], onDone);
      for (let step = 0; step < steps; step += 1) vi.advanceTimersToNextTimer();
      stop();
      expect(vi.getTimerCount()).toBe(0);
      expect(onDone).not.toHaveBeenCalled();
    }
  });

  it('tests make way for matches and scripts, and never push one out', () => {
    const browser = new FakeBrowser();
    const { tests, practice, store } = browser.openTab();
    const test = testOf();
    const match = matchOf(test, 0);
    if (!match) throw new Error('There is no match.');
    const first = practice.add(match);
    tests.keep(test);
    const full = () => [...browser.data].flat().join('').length + 10;
    browser.quota = full();
    const second = practice.add(match);
    expect(keysOf(browser, TEST_PREFIX)).toEqual([]);
    expect([first, second].every((id) => practice.find(id).match !== null)).toBe(true);

    browser.quota = full();
    const before = [...browser.data];
    const id = tests.keep(test);
    expect(tests.find(id)).toEqual({ match: test, problem: 'full' });
    expect([...browser.data]).toEqual(before);
    expect(tests.hasUnsaved()).toBe(true);

    browser.quota = Infinity;
    tests.keep(testOf(hunter, { seeds: seedsFrom(70) }));
    browser.quota = full();
    store.add({ name: 'Mine', content: text('move') });
    expect(store.getSnapshot().scripts[0]?.problem).toBeNull();
    expect(keysOf(browser, TEST_PREFIX)).toEqual([]);
    expect(practice.find(first).match).not.toBeNull();
  });

  it('without storage, a test lasts as long as the page', () => {
    const browser = new FakeBrowser();
    browser.blocked = true;
    const { tests } = browser.openTab();
    const id = tests.keep(testOf());
    expect(tests.find(id)).toMatchObject({ problem: 'unavailable' });
    expect(tests.last('a')?.id).toBe(id);
    expect(browser.openTab().tests.last('a')).toBeNull();
  });
});

describe('stored data that isn’t a test', () => {
  const write = (value: unknown) => {
    const browser = new FakeBrowser();
    browser.data.set(`${TEST_PREFIX}x`, typeof value === 'string' ? value : JSON.stringify(value));
    return browser.openTab().tests;
  };
  const good = () => ({ format: 1, playedAt: 5, match: testOf() });
  type Good = ReturnType<typeof good>;
  const change =
    (edit: (test: Record<string, unknown>, starts: Record<string, unknown>[]) => void) =>
    (record: Good): unknown => {
      const match = record.match as unknown as Record<string, unknown>;
      edit(match, match['starts'] as Record<string, unknown>[]);
      return record;
    };
  const inFirst = (field: string, value: unknown) =>
    change((_, [first]) => {
      if (first) first[field] = value;
    });
  const cases: [string, (record: Good) => unknown][] = [
    ['nothing', () => ''],
    ['half of it', (record) => JSON.stringify(record).slice(0, -1)],
    ['a list', (record) => [record]],
    ['another field', (record) => ({ ...record, more: 1 })],
    ['a match in its place', (record) => ({ ...record, match: matchOf(record.match, 0) })],
    ['nine starts', change((_, starts) => starts.pop())],
    ['eleven starts', change((_, starts) => starts.push({ ...starts[0], seed: 'ffffff' }))],
    ['no starts', change((test) => (test['starts'] = []))],
    ['starts that aren’t a list', change((test) => (test['starts'] = { length: 10 }))],
    ['a start twice', change((_, starts) => (starts[1] = { ...starts[0] }))],
    ['an empty start', change((_, starts) => (starts[0] = {}))],
    ['a field too many', change((test) => (test['seed'] = '000001'))],
    ['a blank name', change((test) => (test['name'] = ' '))],
    ['no script', change((test) => delete test['script'])],
    ...['seed', 'checksum', 'outcome', 'reason', 'turns'].flatMap(
      (field): [string, (record: Good) => unknown][] => [
        [`no ${field}`, inFirst(field, undefined)],
        [`a ${field} of a wrong type`, inFirst(field, {})],
        [`a blank ${field}`, inFirst(field, '')],
      ],
    ),
    ['a field too many in a start', inFirst('more', 1)],
    ['a seed in capitals', inFirst('seed', '00000A')],
    ['a seed that isn’t ASCII', inFirst('seed', '00000é')],
    ['an outcome that there isn’t', inFirst('outcome', 'won')],
    [
      'a draw that energy decided',
      change((_, starts) =>
        Object.assign(starts[0] ?? {}, { outcome: 'draw', reason: 'destroyed-energy' }),
      ),
    ],
    ['more turns than there are', inFirst('turns', 201)],
    ['half a turn', inFirst('turns', 1.5)],
    ['turns below zero', inFirst('turns', -1)],
  ];

  it('is refused, one change away from data that is accepted', () => {
    const record = good();
    expect(write(record).find('x').match).toEqual(record.match);
    expect(
      write(change((test) => (test['name'] = 'é🤖'.repeat(20)))(good())).last(),
    ).not.toBeNull();
  });

  const scriptOf = (typed: string) => ({ id: 'a', content: text(typed) });
  const block = (body: unknown[]) => ({
    ...{ id: 'a', content: { type: 'blocks', program: { astVersion: 1, body } } },
  });
  it.each<[string, string, unknown]>([
    ['a script that can’t run', 'script', scriptOf('mvoe')],
    ['an empty script', 'script', scriptOf('')],
    ['a script that isn’t ASCII', 'script', scriptOf('é🤖\r\n'.repeat(20_000))],
    ['a script nested too deep', 'script', scriptOf('loop { '.repeat(20_000))],
    ['blocks with nothing in them', 'script', block([])],
    ['another script than the one that ran', 'script', scriptOf('shoot')],
    ['a version of the engine that this release doesn’t have', 'engineVersion', '9.9.9'],
  ])('is not compared with, although it can be read: %s', (_, field, value) => {
    const tests = write(change((test) => (test[field] = value))(good()));
    expect(tests.find('x').match).not.toBeNull();
    expect(beforeIn(tests, tests.keep(testOf(text('move'))))).toBeNull();
  });

  it('can have a start that energy decided', () => {
    for (const outcome of ['win', 'loss']) {
      const won = { outcome, reason: 'destroyed-energy' };
      const record = change((_, starts) => Object.assign(starts[0] ?? {}, won))(good());
      expect(write(record).find('x').match?.starts[0]).toMatchObject(won);
    }
  });

  it.each(cases)('is called damaged: %s', (_, damage) => {
    const tests = write(damage(good()));
    expect(tests.find('x')).toEqual({ match: null, reason: 'damaged' });
    expect(tests.last('a')).toBeNull();
    // Nothing that follows depends on it.
    const id = tests.keep(testOf());
    expect(beforeIn(tests, id)).toBeNull();
  });

  it('is told from a newer test, and from one against a bot that is gone', () => {
    expect(write({ format: 2 }).find('x')).toEqual({ match: null, reason: 'newer' });
    const gone = change((test) => (test['opponent'] = 'retired'))(good());
    expect(write(gone).find('x')).toEqual({ match: null, reason: 'no-opponent' });
  });
});

describe('the address of a replay', () => {
  const setUp = () => {
    const { tests, practice, challenges } = new FakeBrowser().openTab();
    const test = testOf();
    const [testId, alone] = [tests.keep(test), matchOf(test, 0)];
    if (!alone) throw new Error('There is no match.');
    return {
      ...{ test, testId, matchId: practice.add(alone), alone },
      find: (id: string) =>
        findWatched(id, { practiceStore: practice, startTests: tests, challenges }),
    };
  };

  it('leads to a match that was run alone, or to each of the ten', () => {
    const { test, testId, matchId, alone, find } = setUp();
    expect(find(matchId)).toMatchObject({ found: { match: alone }, inSet: null });
    for (let index = 0; index < STARTS; index += 1) {
      expect(find(idInTest(testId, index))).toEqual({
        found: { match: matchOf(test, index), problem: null },
        inSet: { kind: 'test', id: testId, test, index },
        isOfSet: true,
      });
    }
  });

  it('leads to nothing if anything about it is odd', () => {
    const { testId, matchId, find } = setUp();
    const ends = ['', '-', '-0', '-00', '-01', '-11', '-99', '-100', '--1', '-1-1', '-1 ', '-1\n'];
    const odd = ['-1.0', '-1e0', '-١', '-+1', '/1', '-1/..', '-1;ls', '-$(ls)', '-NaN'];
    const ids = [...ends, ...odd].map((end) => testId + end);
    // And what a small generator makes of the characters that matter.
    let state = 105;
    const next = (below: number) => {
      state = (state * 48_271) % 2_147_483_647;
      return state % below;
    };
    const parts = ['-', '0', '1', '10', testId, matchId, '..', '/', '%2F', ' ', 'é', '\r\n', '<b>'];
    for (let count = 0; count < 2000; count += 1) {
      const id = Array.from({ length: next(5) }, () => parts[next(parts.length)]).join('');
      const isGood =
        id === matchId ||
        (id.startsWith(`${testId}-`) && /-([1-9]|10)$/.test(id) && id.split('-').length === 2);
      if (!isGood) ids.push(id);
    }
    for (const id of [...ids, '__proto__', 'constructor-1', 'x'.repeat(100_000)]) {
      expect(find(id).found, id.slice(0, 80)).toEqual({ match: null, reason: 'missing' });
    }
  });
});
