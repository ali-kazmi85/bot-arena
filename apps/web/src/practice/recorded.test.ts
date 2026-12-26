// Practice matches that a browser kept from engine 1.0.0, as that release stored them (#90). They
// include ties of both kinds where one bot had taken more energy, which would have a winner now.
import { isWonByEnergy } from '@bot-arena/contracts';
import { ENGINE_VERSION } from '@bot-arena/engine';
import { describe, expect, it } from 'vitest';
import { accountOf, plainText } from '../replay/account.ts';
import { openReplay } from '../replay/openReplay.ts';
import { FakeBrowser } from '../scripts/fakeBrowser.ts';
import { beforeIn } from './beforeIn.ts';
import { castOf, newMatch, outcomeOf, playAgain, type PracticeMatch } from './match.ts';
import recorded from './recorded/practice-1.0.0.json' with { type: 'json' };
import { MATCH_PREFIX, TEST_PREFIX } from './store.ts';
import { findWatched, idInTest } from './watched.ts';

const kept = [...recorded.matches, recorded.test];
function openTab() {
  const browser = new FakeBrowser();
  for (const { key, stored } of kept) browser.data.set(key, stored);
  const { practice, tests, challenges } = browser.openTab();
  return { practiceStore: practice, startTests: tests, challenges };
}

/** What the replay page and the lists do with a stored match. */
function watch(match: PracticeMatch | null) {
  const played = match && playAgain(match);
  if (!played) throw new Error('The match can’t be played.');
  const cast = castOf(match, new Set());
  const { log, traces } = played;
  const { replay, problem } = openReplay(log, { cast, traces, script: match.script });
  expect(problem).toBeNull();
  expect(Object.keys(replay?.scripts ?? {})).toEqual(['A', 'B']);
  expect(log.engineVersion).toBe('1.0.0');
  const end = accountOf(log, log.turns.length, cast).map(plainText).at(-1);
  return { result: log.result, end };
}

/** How the same match goes now. */
const nowOf = ({ seed, opponent, name, script: { id, content } }: PracticeMatch) =>
  newMatch(id, { name, content }, { seed, opponent });

describe('a practice match from before energy broke ties', () => {
  it.each(recorded.matches)('opens with the result that it had: $story', ({ key, result }) => {
    const { found } = findWatched(key.slice(MATCH_PREFIX.length), openTab());
    const { result: shown, end } = watch(found.match);
    expect(shown).toEqual(result);
    expect(end).not.toMatch(/energy/);
    if (result.winner === null) expect(end).toMatch(/so it’s a draw\.$/);
  });

  it('includes ties that would have a winner now', () => {
    const { practiceStore } = openTab();
    const changed = practiceStore.all().flatMap(({ found: { match } }) => {
      const now = match && nowOf(match);
      expect(now?.match.engineVersion).toBe(ENGINE_VERSION);
      return now && isWonByEnergy(now.result.reason)
        ? `${now.result.reason} ${now.result.winner}`
        : [];
    });
    expect(changed.sort()).toEqual([
      ...['destroyed-energy A', 'destroyed-energy B'],
      ...['turn-limit-energy A', 'turn-limit-energy B'],
    ]);
  });
});

it('a test of ten starts from before isn’t compared with', () => {
  const { startTests } = openTab();
  const old = startTests.find(recorded.test.key.slice(TEST_PREFIX.length)).match;
  if (!old) throw new Error('The test can’t be read.');
  // Its matches can be watched as they were, but they were played by other rules.
  const script = { ...old.script, content: { type: 'text' as const, text: 'move' } };
  const starts = old.starts.map(({ seed }) => {
    const played = newMatch(
      script.id,
      { name: old.name, content: script.content },
      { ...old, seed },
    );
    if (!played) throw new Error('The match can’t be played.');
    const { reason, turns } = played.result;
    return {
      ...{ seed, checksum: played.match.checksum, reason, turns },
      outcome: outcomeOf(played.result),
    };
  });
  const id = startTests.keep({ ...old, script, starts, engineVersion: ENGINE_VERSION });
  expect(beforeIn(startTests, id)).toBeNull();
  // Nor the other way around, for a test that a tab with the older release ran since.
  expect(beforeIn(startTests, startTests.keep(old))).toBeNull();
  const recent = startTests.keep({ ...old, script });
  expect(beforeIn(startTests, recent)).toBeNull();
});

it('a test of ten starts from before keeps its ten results, and each opens', () => {
  const stores = openTab();
  const id = recorded.test.key.slice(TEST_PREFIX.length);
  const { match: test } = stores.startTests.find(id);
  expect(test?.starts).toHaveLength(10);
  for (const [index, { outcome, reason, turns }] of test?.starts.entries() ?? []) {
    const { found, inSet } = findWatched(idInTest(id, index), stores);
    expect(inSet?.index).toBe(index);
    const { result } = watch(found.match);
    expect({ outcome: outcomeOf(result), reason: result.reason, turns: result.turns }).toEqual({
      ...{ outcome, reason, turns },
    });
  }
});
