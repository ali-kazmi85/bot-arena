import {
  K_FACTOR,
  MATCHES_PER_SERIES,
  STARTING_RATING,
  versionSchema,
  type EndReason,
  type Outcome,
  type Series,
  type Version,
} from '@bot-arena/contracts';
import { apiExamples } from '@bot-arena/contracts/fixtures';
import { describe, expect, it } from 'vitest';
import { randomFrom } from '../../../../packages/script/test/helpers.ts';
import {
  changedElsewhere,
  changeText,
  dateText,
  fewOpponents,
  headline,
  ordinal,
  progressText,
  ratingText,
  energyNote,
  resultText,
  summary,
  waitText,
  whenText,
} from './words.ts';

type Ranked = Extract<Version['ranking'], { status: 'ranked' }>;
const example = apiExamples.getVersion.success.find(({ ranking }) => ranking.status === 'ranked');
if (example?.ranking.status !== 'ranked') throw new Error('There is no example');
const { ranking } = example;

const of = (change: Partial<Ranked>, version: Partial<Version> = {}) => {
  const changed = { ...ranking, ...change };
  return `${headline(changed)} / ${summary({ ...example, ...version }, changed)}`;
};

describe('the results in words', () => {
  it('are the design’s for a climb', () => {
    expect(of({})).toBe(
      'climbed to 1220 / Version 1 won 28 of 50 matches. Its rating went from 1200 to 1220, which puts you in 9th place.',
    );
  });

  it('read well for a loss, no change, a later version and an old one', () => {
    expect(of({ ratingBefore: 1220, ratingAfter: 1188, rank: 21 }, { number: 3 })).toBe(
      'dropped to 1188 / Version 3 won 28 of 50 matches. Your rating went from 1220 to 1188, which puts you in 21st place.',
    );
    expect(of({ ratingAfter: 1200, rank: 1 })).toBe(
      'stayed at 1200 / Version 1 won 28 of 50 matches. Its rating is still 1200, which puts you in 1st place.',
    );
    expect(of({ rank: 11 }, { active: false })).toMatch(/ to 1220, which put you in 11th place\.$/);
    expect(of({ ratingAfter: 1200 }, { active: false, number: 2 })).toMatch(
      /Your rating was still 1200, which put you in 9th place\.$/,
    );
  });

  it('count wins from none to all', () => {
    const won = (matchesWon: number, matchesPlayed: number) =>
      /won (.*?)\./.exec(of({ matchesWon, matchesPlayed }))?.[1];
    expect(won(0, 30)).toBe('none of its 30 matches');
    expect(won(1, 30)).toBe('1 of 30 matches');
    expect(won(50, 50)).toBe('all 50 matches');
  });

  it('have the right ending for every rank', () => {
    const ranks = [1, 2, 3, 4, 10, 11, 12, 13, 20, 21, 22, 23, 101, 111, 112, 113, 1021];
    expect(ranks.map(ordinal).join(' ')).toBe(
      '1st 2nd 3rd 4th 10th 11th 12th 13th 20th 21st 22nd 23rd 101st 111th 112th 113th 1021st',
    );
  });

  it('have a sign on every change, and a real minus', () => {
    expect([5.5, 8, -2.3, -32, 0, -0, 0.04, -0.04].map(changeText)).toEqual([
      '+5.5',
      '+8.0',
      '−2.3',
      '−32.0',
      '0.0',
      '0.0',
      '0.0',
      '0.0',
    ]);
    expect([1200, 0, -17].map(ratingText)).toEqual(['1200', '0', '−17']);
  });
});

describe('fewer than five opponents', () => {
  const { series } = ranking;
  const builtIn = series.map((one) => ({ ...one, opponent: { ...one.opponent, builtIn: true } }));

  it('are explained, and five aren’t', () => {
    expect(fewOpponents(series)).toBeNull();
    expect(fewOpponents(builtIn)).toBeNull();
    expect(fewOpponents(series.slice(0, 4))).toBe(
      'There were only 4 other bots to play, so it played 40 matches instead of 50.',
    );
    expect(fewOpponents(series.slice(0, 1))).toBe(
      'There was only 1 other bot to play, so it played 10 matches instead of 50.',
    );
    expect(fewOpponents([...builtIn.slice(0, 3), ...series.slice(3, 4)])).toMatch(/^There were/);
    expect(fewOpponents(builtIn.slice(0, 3))).toBe(
      'Nobody else had submitted a bot yet, so it played only the built-in bots: 30 matches instead of 50.',
    );
  });
});

describe('changes that don’t add up', () => {
  const random = randomFrom(34);
  const outcomes: Outcome[] = ['win', 'draw', 'loss'];
  let ids = 0;
  const id = () => `00000000-0000-4000-8000-${String((ids += 1)).padStart(12, '0')}`;

  /** A run as the server would send it, with what others' runs did to the rating in between. */
  function randomRun(elsewhere: number): Version {
    let rating = STARTING_RATING + (random(4_000) - 2_000) / 7;
    const ratingBefore = Math.round(rating);
    const series = Array.from({ length: 1 + random(5) }, (): Series => {
      const matches = Array.from({ length: MATCHES_PER_SERIES }, () => ({
        id: id(),
        outcome: outcomes[random(3)] ?? 'win',
      }));
      const count = (outcome: Outcome) => matches.filter((one) => one.outcome === outcome).length;
      const points = count('win') + count('draw') / 2;
      const change = K_FACTOR * (points / MATCHES_PER_SERIES - random(1_000) / 1_000);
      rating += change;
      return {
        opponent: { id: id(), name: 'someone', builtIn: false },
        opponentRating: 1200,
        matches,
        points,
        ratingChange: Math.round(change * 10) / 10,
      };
    });
    const matches = series.flatMap((one) => one.matches);
    return versionSchema.parse({
      ...example,
      ranking: {
        status: 'ranked',
        matchesPlayed: matches.length,
        matchesWon: matches.filter(({ outcome }) => outcome === 'win').length,
        ratingBefore,
        ratingAfter: Math.round(rating + elsewhere),
        rank: 1 + random(500),
        series,
      },
    });
  }

  it('are explained if others’ runs did it, and never for rounding alone', () => {
    for (let run = 0; run < 2_000; run += 1) {
      for (const [elsewhere, expected] of [
        [0, false],
        [3, true],
        [-3, true],
        [90, true],
      ] as const) {
        const version = randomRun(elsewhere);
        if (version.ranking.status !== 'ranked') throw new Error('It is ranked');
        expect(changedElsewhere(version.ranking), JSON.stringify(version.ranking)).toBe(expected);
        const words = `${headline(version.ranking)} ${summary(version, version.ranking)}`;
        expect(words).not.toMatch(/undefined|NaN|-|\.\d/);
      }
    }
  });
});

it('says how far a ranking is', () => {
  expect(progressText(0, null)).toBe('Choosing opponents…');
  expect(progressText(0, 50)).toBe('0 of 50 matches played');
  expect(progressText(20, 30)).toBe('20 of 30 matches played');
});

it('gives the time of the reset on the player’s own clock and day', () => {
  const midnight = new Date('2026-12-25T00:00:00.000Z');
  const at = (now: string, zone: string) =>
    whenText(midnight, new Date(now), zone).replace(' ', ' ');
  expect(at('2026-12-24T10:00:00Z', 'UTC')).toBe('12:00 AM tomorrow');
  expect(at('2026-12-24T10:00:00Z', 'Asia/Karachi')).toBe('5:00 AM tomorrow');
  expect(at('2026-12-24T20:00:00Z', 'Asia/Karachi')).toBe('5:00 AM today');
  expect(at('2026-12-24T10:00:00Z', 'America/New_York')).toBe('7:00 PM today');
  expect(at('2026-12-24T10:00:00Z', 'Asia/Kolkata')).toBe('5:30 AM tomorrow');
});

it('says how long to wait', () => {
  expect([1, 5, 45, 46, 60, undefined].map(waitText)).toEqual([
    '1 second',
    '5 seconds',
    '45 seconds',
    'about a minute',
    'about a minute',
    'about a minute',
  ]);
});

it('says how a match ended', () => {
  const at = (reason: EndReason, turns: number) => ({ reason, turns });
  expect(resultText('win', at('destroyed', 25))).toBe('Win on turn 25');
  expect(resultText('draw', at('destroyed', 9))).toBe('Draw on turn 9');
  expect(resultText('loss', at('destroyed', 200))).toBe('Loss on turn 200');
  expect(resultText('win', at('turn-limit', 200))).toBe('Win at the turn limit');
  expect(resultText('win', at('destroyed-energy', 200))).toBe('Win on turn 200, with more energy');
  expect(resultText('loss', at('destroyed-energy', 17))).toBe('Loss on turn 17, with less energy');
  expect(resultText('win', at('turn-limit-energy', 200))).toBe(
    'Win at the turn limit, with more energy',
  );
  expect(resultText('loss', at('turn-limit-energy', 200))).toBe(
    'Loss at the turn limit, with less energy',
  );
  expect(resultText('draw', at('turn-limit', 200))).toBe('Draw at the turn limit');
});

it('writes any moment that storage can hold, or nothing', () => {
  expect(dateText(Date.UTC(2026, 11, 24, 12))).toMatch(/^Dec 2[45], 2026, \d+:\d\d [AP]M$/);
  expect(dateText(0)).toMatch(/19(69|70)/);
  for (const time of [8.64e15 + 1, Number.MAX_SAFE_INTEGER, NaN]) expect(dateText(time)).toBeNull();
});

it('says how many matches energy decided, if it decided any', () => {
  expect(energyNote(0)).toBeNull();
  expect(energyNote(3)).toBe(
    'Energy decided 3 of these: both bots had equal health, and the one that had taken more energy won.',
  );
});
