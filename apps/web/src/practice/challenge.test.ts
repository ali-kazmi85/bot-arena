import type { Outcome } from '@bot-arena/contracts';
import { builtInBots, builtInPrograms, parseScript, rivalPrograms } from '@bot-arena/script';
import { rivals } from '@bot-arena/script/rivals';
import { describe, expect, it } from 'vitest';
import { mayReveal } from '../replay/cast.ts';
import { openReplay } from '../replay/openReplay.ts';
import { challengeNote, challengeText, extraHint, heardText } from '../pages/rivals/words.ts';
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
    for (const seen of ['', 'W', 'WWWWWWW', 'WWWWWWWWL', 'LLLLLLLLL', 'WDLWDLWDL']) {
      const rest = STARTS - seen.length;
      const texts = ['W', 'D', 'L'].map((other) => {
        const challenge = challengeOf(seen + other.repeat(rest), seen.length);
        const none = new Set<string>();
        return [
          ...[challengeText(challenge, none), heardText(challenge, none)],
          challengeNote(challenge),
        ];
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
    // The target is reached with starts left.
    expect(at('WWWWWWLWLL', 7)).toBe('Loss. 6 wins so far, 7 needed. 3 starts left.');
    expect(at('WWWWWWLWLL', 8)).toBe(
      'Win. 7 wins, so you’ve reached the target of 7! 2 starts left.',
    );
    expect(at('WWWWWWLWLL', 9)).toBe(
      'Loss. 7 wins, so you’ve reached the target of 7! 1 start left.',
    );
    const again = 'Change your bot, then try again from ten new starts.';
    expect(at('WWWWWWDLLL', 10)).toBe(
      `6 wins, 1 draw, 3 losses. So close! 1 more win would have beaten Patrol. ${again}`,
    );
    expect(at('WWWWWDLLLL', 10)).toContain('So close! 2 more wins would have beaten Patrol.');
    for (const results of ['WWWWDLLLLL', 'WLLLLLLLLL']) {
      const said = at(results, 10);
      expect(said).toContain(
        `It takes 7 wins to beat Patrol, so there’s still some way to go. ${again}`,
      );
      expect(said).not.toContain('close');
    }
    expect(at('DLLLLLLLLL', 10)).toBe(
      `0 wins, 1 draw, 9 losses. No win against Patrol this time. Its hint is a good place to start. ${again}`,
    );
    expect(at('WWWWWWWDDL', 10, 'patrol')).toMatch(
      /You beat Patrol! Collector is the next rival\./,
    );
    const all = rivals.map(({ id }) => id);
    expect(at('WWWWWWWDDL', 10, ...all)).toMatch(/You’ve beaten every rival\./);
  });

  it('is heard in three sentences, and the last one is the result', () => {
    const heard = (results: string) =>
      Array.from({ length: STARTS + 1 }, (_, shown) =>
        heardText(challengeOf(results, shown), new Set()),
      );
    for (const results of ['WWWWWWWWWW', 'WLWLDDWLLL', 'LLLLLLLLLL']) {
      const all = heard(results);
      const wins = results.slice(0, 5).replaceAll(/[^W]/g, '').length;
      expect(new Set(all.slice(0, 5))).toEqual(
        new Set(['Playing 10 matches against Patrol. 7 wins needed.']),
      );
      expect(new Set(all.slice(5, 10))).toEqual(
        new Set([`After 5 matches: ${wins} wins so far, 7 needed.`]),
      );
      expect(all[10]).toBe(challengeText(challengeOf(results, STARTS), new Set()));
    }
  });

  it('a hint has one more sentence for a script that it isn’t enough for', () => {
    const extra = (rival: 'patrol' | 'collector' | 'prowler', text: string) => {
      const { program } = parseScript(text);
      if (!program) throw new Error(`Not a script: ${text}`);
      const said = extraHint(rival, program);
      return said === null
        ? 'nothing'
        : /turn left instead when radar/.test(said)
          ? 'left'
          : 'else if';
    };
    const [charger, sentry, hunter] = builtInBots.map(({ text }) => text) as [
      string,
      string,
      string,
    ];
    const ahead = 'if radar is ahead { shoot }';
    const left = 'if radar is left { move turn left }';
    const beside = (text: string, block: string) => [
      text.replace('loop {', `loop { ${block}`),
      text.replace(/\}$/, `${block} }`),
    ];
    const waiting = hunter.replace(/move(?=\s+\}\s+\}$)/, 'shoot');
    const watchful = sentry.replace('} else {', '} else if radar is ahead { shoot } else {');
    const noLastMove = waiting.replace(/shoot(?=\s+\}\s+\}$)/, '');
    const hinted = charger.replace(/ahead \{\s+move/, 'ahead { shoot');
    const inElse = (text: string, block: string) =>
      text.replace(/turn right(?=\s+\}\s+\}$)/, `${block} turn right`);
    const turnLeft = 'if radar is left { turn left }';
    const all = (rival: 'patrol' | 'collector', texts: string[], says: string) =>
      texts.map((text) => [rival, text, says] as const);
    for (const [rival, text, says] of [
      ['patrol', hunter, 'nothing'],
      ['patrol', waiting, 'nothing'],
      ['patrol', sentry, 'else if'],
      ['patrol', watchful, 'nothing'],
      ['patrol', charger, 'left'],
      ...all('patrol', [...beside(hunter, ahead), ...beside(sentry, ahead)], 'else if'),
      ['patrol', inElse(sentry, ahead), 'else if'],
      ...all('patrol', beside(charger, ahead), 'left'),
      ['patrol', hinted, 'left'],
      ['patrol', inElse(hinted, turnLeft), 'left'],
      // These do well as they are, and the advice would make some of them worse.
      ...all('patrol', [...beside(noLastMove, ahead), ...beside(hinted, turnLeft)], 'nothing'),
      ...all('collector', beside(waiting, left), 'nothing'),
      ['collector', sentry, 'nothing'],
      [
        'patrol',
        sentry.replace('turn right', `${ahead.slice(0, -1)}} else { turn right }`),
        'nothing',
      ],
      ['collector', waiting, 'nothing'],
      ['collector', watchful, 'else if'],
      ['collector', watchful.replace('} else {', `} else ${left} else {`), 'nothing'],
      ...all('collector', beside(watchful, left), 'else if'),
      ['prowler', sentry, 'nothing'],
      // Wherever the conditions are, and with nothing to add an “else if” to.
      ['patrol', `loop { loop 2 { ${ahead} else { move } } }`, 'left'],
      ['patrol', `loop { ${ahead} else { turn right } }`, 'nothing'],
      ['patrol', 'loop { shoot }', 'nothing'],
      ['collector', '', 'nothing'],
    ] as const) {
      expect(extra(rival, text), `${rival}: ${text}`).toBe(says);
    }
    expect(extraHint('patrol', null)).toBeNull();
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
