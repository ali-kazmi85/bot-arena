// What a player sees of an old match after each kind of change that a release can make.
import { arena1, type Program } from '@bot-arena/contracts';
import { playMatch, serializeLog, type MatchOutput } from '@bot-arena/engine';
import { builtInBots, builtInPrograms, parseScript, rivalPrograms } from '@bot-arena/script';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { generatedMatches } from '../../../../packages/engine/test/generated.ts';
import type { Content } from '../scripts/content.ts';
import { FakeBrowser } from '../scripts/fakeBrowser.ts';
import { beforeIn } from './beforeIn.ts';
import { castOf, newMatch, playAgain } from './match.ts';
import type { OpponentId } from './opponents.ts';
import { playStarts, STARTS, type StartTest } from './startTest.ts';

vi.mock('@bot-arena/engine', async (load) => {
  const engine = await load<typeof import('@bot-arena/engine')>();
  return { ...engine, playMatch: vi.fn(engine.playMatch) };
});
const engine = vi.mocked(playMatch);
const enginePlays = engine.getMockImplementation() ?? playMatch;

const undo: (() => void)[] = [];
afterEach(() => {
  for (const restore of undo.splice(0).reverse()) restore();
  engine.mockImplementation(enginePlays);
});

/** Changes a part of the game until the test ends. */
function change<T extends object, K extends keyof T>(part: T, key: K, value: T[K]) {
  const before = part[key];
  part[key] = value;
  undo.push(() => {
    part[key] = before;
  });
}
const changeOutput = (edit: (output: MatchOutput) => void) => {
  engine.mockImplementation((...input) => {
    const output = structuredClone(enginePlays(...input));
    edit(output);
    return output;
  });
};

function programOf(text: string): Program {
  const { program } = parseScript(text);
  if (!program) throw new Error('The script has errors.');
  return program;
}

const setup = { seed: '000004', opponent: 'sentry' } as const;
const run = (content: Content, seed: string = setup.seed) => {
  const played = newMatch('a', { name: 'Mine', content }, { ...setup, seed });
  if (!played) throw new Error('The match can’t be played.');
  return played.match;
};
const hunter: Content = { type: 'text', text: builtInBots[2].text };
/** Sentry with one more branch, as a release could improve it. */
const newSentry = programOf(`loop {
  if scan is enemy {
    shoot
  } else if scan is energy {
    move
  } else {
    turn right
  }
}`);

describe('a match from before a release', () => {
  it('is shown as it was if nothing about it has changed', () => {
    const match = run(hunter);
    const before = playAgain(match);
    change(builtInPrograms, 'charger', newSentry);
    expect(playAgain(match)).toEqual(before);
    expect(before).not.toBeNull();
  });

  it('isn’t shown with a changed opponent, although most logs stay the same', () => {
    const seeds = generatedMatches.slice(0, 100).map(({ seed }) => seed);
    const matches = seeds.map((seed) => run(hunter, seed));
    const logs = matches.map((match) => serializeLog(playAgain(match)?.log ?? raise()));
    change(builtInPrograms, 'sentry', newSentry);
    const same = seeds.filter((seed, index) => {
      const scripts = { A: builtInPrograms.hunter, B: newSentry };
      return serializeLog(playMatch({ map: arena1, seed, scripts }).log) === logs[index];
    });
    expect(same.length).toBeGreaterThan(50);
    expect(matches.filter((match) => playAgain(match) !== null)).toEqual([]);
  });

  it('isn’t shown if only a part of the opponent that never ran has changed', () => {
    const rare = (word: string) =>
      programOf(`loop { shoot if scan is energy { if scan is wall { ${word} } } }`);
    change(builtInPrograms, 'sentry', rare('move'));
    const match = run({ type: 'text', text: 'loop { turn left }' });
    const before = playAgain(match);
    change(builtInPrograms, 'sentry', rare('shoot'));
    const scripts = { A: programOf('loop { turn left }'), B: rare('shoot') };
    expect(playMatch({ map: arena1, seed: setup.seed, scripts })).toEqual(before);
    expect(playAgain(match)).toBeNull();
  });

  it('isn’t shown with a wall in another place, which the log doesn’t have', () => {
    const match = run({ type: 'text', text: 'loop { turn left }' });
    const log = playAgain(match)?.log;
    change(arena1, 'walls', arena1.walls.slice(1));
    const scripts = { A: programOf('loop { turn left }'), B: builtInPrograms.sentry };
    expect(playMatch({ map: arena1, seed: setup.seed, scripts }).log).toEqual(log);
    expect(playAgain(match)).toBeNull();
  });

  it('isn’t shown with another engine version', () => {
    const match = run(hunter);
    changeOutput(({ log }) => {
      log.engineVersion = '1.0.1';
    });
    expect(playAgain(match)).toBeNull();
  });

  it('isn’t shown if the sensors now read something else, but the bots do the same', () => {
    const match = run(hunter);
    changeOutput(({ traces }) => {
      const step = traces.A.turns.flatMap(({ steps }) => steps).find((s) => 'sensor' in s);
      if (step && 'sensor' in step && step.sensor === 'scan') step.x += 1;
    });
    expect(playAgain(match)).toBeNull();
  });

  it('isn’t shown if the player’s text now means something else, or nothing', () => {
    const match = run({ type: 'text', text: 'move' });
    for (const text of ['shoot', 'mvoe']) {
      const script = { id: 'a', content: { type: 'text' as const, text } };
      expect(playAgain({ ...match, script })).toBeNull();
    }
  });

  it('is shown under the new name of its opponent, which is still the same bot', () => {
    const match = run(hunter);
    const before = playAgain(match);
    change(builtInBots[1] as { name: string }, 'name', 'Guard');
    expect(playAgain(match)).toEqual(before);
    expect(castOf(match, new Set()).names.B).toBe('Guard');
  });
});

describe('the counts of a test before the player’s changes, after a release', () => {
  const seeds = generatedMatches.slice(0, STARTS).map(({ seed }) => seed);
  const testOf = (text: string, opponent: OpponentId = 'sentry'): StartTest => {
    vi.useFakeTimers();
    const onDone = vi.fn<(test: StartTest | null) => void>();
    const script = { name: 'Mine', content: { type: 'text', text } } as const;
    playStarts('a', script, { opponent, seeds }, onDone);
    vi.runAllTimers();
    vi.useRealTimers();
    return onDone.mock.lastCall?.[0] ?? raise();
  };
  const turnLeft = 'loop { turn left }';
  /** Another engine without another version, which changes one of the ten matches. */
  const changeOneMatch = () => {
    engine.mockImplementation((...input) => {
      const output = enginePlays(...input);
      if (input[0].seed !== seeds.at(-1)) return output;
      const { log } = output;
      return { ...output, log: { ...log, result: { ...log.result, turns: 7 } } };
    });
  };
  const releases: [string, OpponentId, () => void][] = [
    [
      'a built-in bot',
      'sentry',
      () => {
        change(builtInPrograms, 'sentry', newSentry);
      },
    ],
    [
      'a rival',
      'patrol',
      () => {
        change(rivalPrograms, 'patrol', newSentry);
      },
    ],
    [
      'a wall',
      'sentry',
      () => {
        change(arena1, 'walls', arena1.walls.slice(1));
      },
    ],
    ['the rules, in one of the ten matches', 'sentry', changeOneMatch],
  ];

  it.each(releases)('aren’t shown if it changed %s', (_, opponent, release) => {
    const browser = new FakeBrowser();
    const { tests } = browser.openTab();
    const old = tests.keep(testOf(turnLeft, opponent));
    const alsoOld = tests.keep(testOf('shoot', opponent));
    expect(beforeIn(tests, alsoOld)).toEqual(tests.find(old).match);
    const stored = [...browser.data];
    release();
    // Neither for a test from before the release, nor for one from after it.
    expect(beforeIn(browser.openTab().tests, alsoOld)).toBeNull();
    const id = tests.keep(testOf('move', opponent));
    expect(beforeIn(tests, id)).toBeNull();
    // Nothing is lost, and the next change is compared again.
    expect([...browser.data].slice(0, stored.length)).toEqual(stored);
    const next = tests.keep(testOf(turnLeft, opponent));
    expect(beforeIn(tests, next)).toEqual(tests.find(id).match);
  });

  it('are shown if it changed only a bot that the test wasn’t against', () => {
    const { tests } = new FakeBrowser().openTab();
    const old = tests.keep(testOf(turnLeft));
    change(builtInPrograms, 'charger', newSentry);
    expect(beforeIn(tests, tests.keep(testOf('shoot')))).toEqual(tests.find(old).match);
  });

  it('aren’t shown beside a test that a tab with another release ran', () => {
    const { tests } = new FakeBrowser().openTab();
    const old = tests.keep(testOf(turnLeft));
    change(builtInPrograms, 'sentry', newSentry);
    const id = tests.keep(testOf('shoot'));
    undo.pop()?.();
    expect(beforeIn(tests, id)).toBeNull();
    // The one before that still counts for a test of today.
    expect(beforeIn(tests, tests.keep(testOf('move')))).toEqual(tests.find(old).match);
  });
});

function raise(): never {
  throw new Error('The match can’t be played again.');
}
