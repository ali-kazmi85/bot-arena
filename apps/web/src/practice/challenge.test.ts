import type { Outcome } from '@bot-arena/contracts';
import { builtInPrograms, rivalPrograms } from '@bot-arena/script';
import { rivals } from '@bot-arena/script/rivals';
import { describe, expect, it } from 'vitest';
import { mayReveal } from '../replay/cast.ts';
import { openReplay } from '../replay/openReplay.ts';
import { challengeNote, challengeText } from '../pages/rivals/words.ts';
import { FakeBrowser } from '../scripts/fakeBrowser.ts';
import { challengeSchema, hasBeaten, isOver, type Challenge } from './challenge.ts';
import { castOf, newMatch, playAgain } from './match.ts';
import { setupOf } from './setup.ts';
import { STARTS } from './startTest.ts';
import { CHALLENGE_PREFIX, KEPT } from './store.ts';
import { findWatched, idInTest } from './watched.ts';

const content = { type: 'blocks', program: builtInPrograms.hunter } as const;
const letters: Record<string, Outcome> = { W: 'win', D: 'draw', L: 'loss' };

/** A challenge with these results. Its checksums are made up, unless a match is played for them. */
const challengeOf = (results: string, shown = 0, opponent: Challenge['opponent'] = 'patrol') =>
  challengeSchema.parse({
    ...{ opponent, name: 'Mine', script: { id: 'a', content }, engineVersion: '1.1.0', shown },
    starts: results.split('').map((letter, index) => ({
      ...{ seed: `00000${index.toString(16)}`, checksum: '00000000', turns: 9 },
      ...{ outcome: letters[letter], reason: letter === 'D' ? 'turn-limit' : 'destroyed' },
    })),
  });

describe('a challenge', () => {
  it.each([
    ['WWWWWWWLLL', true],
    ['LLLWWWWWWW', true],
    ['WWWWWWWWWW', true],
    ['WWWWWWLLLL', false],
    ['WWWWWWDDDD', false],
    ['DDDDDDDDDD', false],
  ])('%s against a target of 7 beats it: %s', (results, isBeaten) => {
    expect(hasBeaten(challengeOf(results, STARTS))).toBe(isBeaten);
    // Not even when the target is reached early.
    for (let shown = 0; shown < STARTS; shown += 1) {
      expect(hasBeaten(challengeOf(results, shown))).toBeNull();
      expect(isOver(challengeOf(results, shown))).toBe(false);
    }
  });

  it('says only what is turned over, for every result that the others can have', () => {
    for (const seen of ['', 'W', 'WWWWWWW', 'WDLWDLWDL']) {
      const rest = STARTS - seen.length;
      const texts = ['W', 'D', 'L'].map((other) => {
        const challenge = challengeOf(seen + other.repeat(rest), seen.length);
        return [challengeText(challenge, new Set()), challengeNote(challenge)];
      });
      expect(new Set(texts.map((text) => JSON.stringify(text))).size).toBe(1);
    }
  });

  it('has words for each stage', () => {
    const at = (results: string, shown: number, ...beaten: string[]) =>
      challengeText(challengeOf(results, shown), new Set(beaten));
    expect(at('WWWWWLLLLL', 0)).toBe('0 wins so far, 7 needed. 10 starts left.');
    expect(at('WLLLLLLLLL', 1)).toBe('Win. 1 win so far, 7 needed. 9 starts left.');
    expect(at('WLLLLLLLLL', 9)).toBe('Loss. 1 win so far, 7 needed. 1 start left.');
    expect(at('WWWWWWDLLL', 10)).toMatch(
      /^6 wins, 1 draw, 3 losses\. That’s 1 win short of the 7 it takes to beat Patrol\./,
    );
    expect(at('WWWWWWWDDL', 10, 'patrol')).toMatch(
      /You beat Patrol! Collector is the next rival\./,
    );
    const all = rivals.map(({ id }) => id);
    expect(at('WWWWWWWDDL', 10, ...all)).toMatch(/You’ve beaten every rival\./);
  });

  it('is kept with what has been seen, which never goes back', () => {
    const browser = new FakeBrowser();
    const [{ challenges }, other] = [browser.openTab(), browser.openTab()];
    const challenge = challengeOf('WWWWWWWLLL');
    const id = challenges.add(challenge);
    expect(challenges.unfinished()?.id).toBe(id);
    challenges.show(id, challenge, 4);
    expect(other.challenges.last()?.match.shown).toBe(4);
    expect(other.challenges.show(id, challenge, 2).shown).toBe(4);
    challenges.show(id, challenge, STARTS);
    expect(other.challenges.unfinished()).toBeNull();
    expect([...browser.data.keys()]).toHaveLength(1);
  });

  it('goes on in memory if storage stops taking it', () => {
    const browser = new FakeBrowser();
    const { challenges } = browser.openTab();
    const challenge = challengeOf('WWWWWWWLLL');
    const id = challenges.add(challenge);
    browser.quota = 0;
    challenges.show(id, challenge, 5);
    expect(challenges.last()).toMatchObject({ id, match: { shown: 5 } });
    expect(challenges.all()).toHaveLength(1);
    browser.blocked = true;
    challenges.show(id, challenge, 6);
    expect(challenges.last()?.match.shown).toBe(6);
  });

  it(`stays while others go: the last ${KEPT} are kept`, () => {
    const browser = new FakeBrowser();
    const { challenges } = browser.openTab();
    for (let count = 0; count < KEPT + 2; count += 1) challenges.add(challengeOf('WWWWWWWLLL'));
    expect(challenges.all()).toHaveLength(KEPT);
  });

  it('makes room for a script only after tests and matches have', () => {
    const browser = new FakeBrowser();
    const { challenges, practice, store } = browser.openTab();
    const id = challenges.add(challengeOf('WWWWWWWLLL'));
    const played = newMatch('a', { name: 'Mine', content }, { seed: '00002a', opponent: 'patrol' });
    const matchId = played ? practice.add(played.match) : '';
    const size = () => [...browser.data].flat().join('').length;
    browser.quota = size() + 10;
    store.add({ name: 'A', content: { type: 'text', text: 'shoot' } });
    expect(practice.find(matchId).match).toBeNull();
    expect(challenges.find(id).match).not.toBeNull();
    browser.quota = size() + 10;
    store.add({ name: 'B', content: { type: 'text', text: 'move'.repeat(200) } });
    expect(challenges.find(id).match).toBeNull();
  });

  const good = challengeOf('WWWWWWWLLL', 3);
  it.each([
    ['nothing seen yet', { shown: 0 }, true],
    ['everything seen', { shown: 10 }, true],
    ['more seen than there are', { shown: 11 }, false],
    ['less than nothing', { shown: -1 }, false],
    ['half a result', { shown: 1.5 }, false],
    ['text for a number', { shown: '3' }, false],
    ['no number', { shown: undefined }, false],
    ['nine starts', { starts: good.starts.slice(1) }, false],
    ['a start twice', { starts: [...good.starts.slice(1), good.starts[1]] }, false],
    ['a blank name', { name: ' ' }, false],
  ])('with %s: accepted is what it should be', (_, change, isGood) => {
    const browser = new FakeBrowser();
    const record = { format: 1, playedAt: 5, match: { ...good, ...change } };
    browser.data.set(`${CHALLENGE_PREFIX}x`, JSON.stringify(record));
    const { challenges } = browser.openTab();
    expect(challenges.find('x').match !== null).toBe(isGood);
    expect(challenges.last() !== null).toBe(isGood);
  });

  it('is only ever against a rival', () => {
    expect(challengeSchema.safeParse({ ...good, opponent: 'hunter' }).success).toBe(false);
  });
});

describe('a match of a challenge', () => {
  it('can be watched once its square is turned over', () => {
    const { challenges, practice, tests } = new FakeBrowser().openTab();
    const stores = { challenges, practiceStore: practice, startTests: tests };
    const id = challenges.add(challengeOf('WWWWWWWLLL', 3));
    for (let index = 0; index < STARTS; index += 1) {
      const { found, inSet } = findWatched(idInTest(id, index), stores);
      expect(inSet).toMatchObject({ kind: 'challenge', id, index });
      if (index < 3) expect(found.match?.seed).toBe(`00000${index}`);
      else expect(found).toEqual({ match: null, reason: 'face-down' });
    }
    expect(findWatched(`${id}-11`, stores).found.match).toBeNull();
  });
});

describe.each(rivals)('the script of $name', ({ id, name }) => {
  const made = newMatch('a', { name: 'Mine', content }, { seed: '00002a', opponent: id });
  if (!made) throw new Error('The match can’t be played.');
  const played = playAgain(made.match);
  if (!played) throw new Error('The match can’t be watched.');
  const open = (beaten: ReadonlySet<string>) => {
    const cast = castOf(made.match, beaten);
    expect(cast.names.B).toBe(name);
    const { log, traces } = played;
    return { cast, ...openReplay(log, { cast, traces, script: made.match.script }) };
  };

  it('isn’t in a replay until it’s beaten', () => {
    const others = rivals.map((rival) => rival.id).filter((other) => other !== id);
    const { cast, replay, problem } = open(new Set(others));
    expect(mayReveal(cast, 'B')).toBe(false);
    expect(problem).toBeNull();
    expect(Object.keys(replay?.scripts ?? {})).toEqual(['A']);
    expect(Object.keys(replay?.traces ?? {})).toEqual(['A']);
  });

  it('is there afterwards, and is what it runs', () => {
    const { cast, replay } = open(new Set([id]));
    expect(mayReveal(cast, 'B')).toBe(true);
    expect(Object.keys(replay?.scripts ?? {})).toEqual(['A', 'B']);
    expect(Object.keys(replay?.traces ?? {})).toEqual(['A', 'B']);
    expect(rivalPrograms[id].body.length).toBeGreaterThan(0);
  });

  it('isn’t needed to practice the same start again', () => {
    expect(setupOf(played.log, open(new Set()).cast)).toEqual({ seed: '00002a', opponent: id });
  });
});
