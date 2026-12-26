import { describe, expect, it } from 'vitest';
import { apiExamples } from '../../fixtures/index.ts';
import {
  apiErrors,
  endpoints,
  endReasonSchema,
  invalidRequest,
  matchSummarySchema,
  MAX_BODY_BYTES,
  outcomeSchema,
  seriesSchema,
} from '../../src/index.ts';
import type { ApiErrorCode, Endpoint, EndpointName, Outcome } from '../../src/index.ts';

type Container = Record<string, unknown>;

function* containers(value: unknown): Generator<Container> {
  if (typeof value !== 'object' || value === null) return;
  yield value as Container;
  for (const child of Object.values(value)) yield* containers(child);
}

const names = Object.keys(endpoints) as EndpointName[];
const responses = names.flatMap((name) => {
  const endpoint: Endpoint = endpoints[name];
  const { success, errors } = apiExamples[name];
  return [
    ...success.map((body, index) => [`${name} ${index}`, endpoint.response.body, body] as const),
    ...Object.entries(errors).map(
      ([code, body]) =>
        [`${name} ${code}`, apiErrors[code as ApiErrorCode].body, body as unknown] as const,
    ),
  ];
});

/** The parts of a value, leaving out the insides of logs, scripts and traces, tested elsewhere. */
const ownParts = (value: unknown) => {
  const tested = [...containers(value)].flatMap(({ log, script, trace }) => [log, script, trace]);
  const skipped = new Set(tested.flatMap((part) => [...containers(part)]));
  return [...containers(value)].filter((part) => !skipped.has(part));
};

describe.each(responses)('%s', (_, schema, example) => {
  const copy: unknown = structuredClone(example);
  const accepts = () => schema.safeParse(copy).success;

  // `record` is only for a page that asks for it, so an answer without it is right too.
  const isOptional = (key: string) => key === 'record';

  it('is refused without any one of its fields, or with another', () => {
    const accepted: string[] = [];
    for (const part of ownParts(copy)) {
      if (Array.isArray(part)) continue;
      for (const [key, value] of Object.entries(part)) {
        Reflect.deleteProperty(part, key);
        if (accepts() && !isOptional(key)) accepted.push(`without ${key}`);
        part[key] = value;
      }
      for (const key of ['extra', 'email', 'é', '', '__proto__', 'constructor']) {
        Object.defineProperty(part, key, { value: 1, enumerable: true, configurable: true });
        if (accepts()) accepted.push(`with ${key}`);
        Reflect.deleteProperty(part, key);
      }
    }
    expect(accepted).toEqual([]);
  });

  it('is refused with a wrong value anywhere', () => {
    const accepted: string[] = [];
    // Wrong for every field. The insides of numbers and names have their own cases.
    const wrongValues = [undefined, 1.25, NaN, Infinity, 1e21, 10n, '', ' ', '\0', [null], {}];
    for (const part of ownParts(copy)) {
      for (const [key, value] of Object.entries(part)) {
        for (const wrong of [...wrongValues, 'x'.repeat(10_000)]) {
          if (wrong === undefined && isOptional(key)) continue;
          part[key] = wrong;
          if (accepts()) accepted.push(`${key} = ${typeof wrong}`);
        }
        part[key] = value;
      }
    }
    expect(accepted).toEqual([]);
  });
});

describe('huge lists', () => {
  /** Junk, junk objects, and copies of a real item, so that every stage of a check is reached. */
  const fillers = [null, {}, 'x'.repeat(20)];

  it.each(responses)('%s: is refused quickly, with few problems', (_, schema, example) => {
    const copy: unknown = structuredClone(example);
    for (const part of ownParts(copy)) {
      for (const [key, value] of Object.entries(part)) {
        if (!Array.isArray(value)) continue;
        for (const filler of [...fillers, ...(value as unknown[]).slice(0, 1)]) {
          part[key] = new Array(300_000).fill(filler);
          const start = performance.now();
          const { error } = schema.safeParse(copy);
          expect(performance.now() - start).toBeLessThan(500);
          expect(error?.issues.length).toBeGreaterThan(0);
          expect(error?.issues.length).toBeLessThan(20);
        }
        part[key] = value;
      }
    }
  });

  it('300,000 unknown fields give a small error', () => {
    const { body } = apiExamples.submitVersion.request;
    const fields = Array.from({ length: 300_000 }, (_, index) => [`field${index}`, 1]);
    const value = { ...(body as object), ...Object.fromEntries(fields) } as unknown;
    const { error } = endpoints.submitVersion.body.safeParse(value);
    if (!error) throw new Error('It was accepted.');
    expect(error.message.length).toBeGreaterThan(MAX_BODY_BYTES);
    expect(invalidRequest('body', error)).toEqual({
      error: 'invalid-request',
      issues: [{ part: 'body', path: [], problem: 'unexpected-field' }],
    });
  });
});

describe('parts that must agree', () => {
  const version = apiExamples.getVersion.success.find(({ ranking }) => ranking.status === 'ranked');
  const [board] = apiExamples.getLeaderboard.success;
  if (version?.ranking.status !== 'ranked' || !board) throw new Error('An example is missing.');
  const { ranking } = version;
  const [series] = ranking.series;
  const [first] = board.entries;
  if (!series || !first) throw new Error('An example is missing.');

  const versionWith = (change: object) => ({ ...version, ranking: change });
  const rankedWith = (change: object) => versionWith({ ...ranking, ...change });
  const [, second, ...rest] = ranking.series;
  const others = second ? [second, ...rest] : [];
  const { matches } = series;
  const boardWith = (change: object) => ({ ...board, ...change });
  const firstWith = (change: object) =>
    boardWith({ entries: [{ ...first, ...change }, ...board.entries.slice(1)] });

  const recordOf = (win: number, draw: number, loss: number) =>
    firstWith({ record: { win, draw, loss } });

  /** The same matches, with another ID for the first. */
  const withFirst = (all: { id: string }[] = [], id = '') =>
    all.map((match, index) => (index === 0 ? { ...match, id } : match));

  // Each case breaks one thing, so it gives exactly one issue, at this path.
  it.each<[string, EndpointName, string, unknown]>([
    [
      'other points',
      'getVersion',
      'ranking.series.0.points',
      rankedWith({ series: [{ ...series, points: 7 }, ...others] }),
    ],
    [
      '9 matches in a series',
      'getVersion',
      'ranking.series.0.matches',
      versionWith({
        status: 'failed',
        series: [{ ...series, matches: matches.slice(1), points: 5.5 }],
      }),
    ],
    [
      '11 matches in a series',
      'getVersion',
      'ranking.series.0.matches',
      versionWith({
        status: 'failed',
        series: [{ ...series, matches: [...matches, ...matches.slice(0, 1)], points: 7.5 }],
      }),
    ],
    ['another number of wins', 'getVersion', 'ranking.matchesWon', rankedWith({ matchesWon: 27 })],
    [
      'another number of matches',
      'getVersion',
      'ranking.matchesPlayed',
      rankedWith({ matchesPlayed: 40 }),
    ],
    [
      '6 series',
      'getVersion',
      'ranking.series',
      versionWith({ status: 'failed', series: [...ranking.series, series] }),
    ],
    [
      'matches for part of a series',
      'getVersion',
      'ranking.matchesTotal',
      versionWith({ status: 'ranking', matchesPlayed: 0, matchesTotal: 45, series: [] }),
    ],
    ...(
      [
        ['more matches than the total', 23, 10, 0],
        ['matches before the opponents are chosen', 23, null, 0],
        ['fewer matches than 2 finished series have', 0, 50, 2],
        ['one match fewer than 2 finished series have', 19, 50, 2],
        ['more finished series than the total', 10, 10, 5],
        ['a finished series before the opponents are chosen', 0, null, 1],
      ] as const
    ).map(([what, matchesPlayed, matchesTotal, count]): [string, EndpointName, string, unknown] => [
      what,
      'getVersion',
      'ranking.matchesPlayed',
      versionWith({
        status: 'ranking',
        matchesPlayed,
        matchesTotal,
        series: ranking.series.slice(0, count),
      }),
    ]),
    [
      'an opponent twice',
      'getVersion',
      'ranking.series',
      rankedWith({ series: [series, { ...second, opponent: series.opponent }, ...rest] }),
    ],
    [
      'a match in two series',
      'getVersion',
      'ranking.series',
      versionWith({
        status: 'failed',
        series: [series, { ...second, matches: withFirst(second?.matches, matches[0]?.id) }],
      }),
    ],
    [
      'a match twice in a series',
      'getVersion',
      'ranking.series',
      versionWith({
        status: 'ranking',
        matchesPlayed: 10,
        matchesTotal: 50,
        series: [{ ...series, matches: withFirst(matches, matches[1]?.id) }],
      }),
    ],
    ['a rank out of order', 'getLeaderboard', 'entries.0.rank', firstWith({ rank: 2 })],
    ["another page's ranks", 'getLeaderboard', 'entries.0.rank', boardWith({ page: 2, total: 20 })],
    [
      'a missing entry',
      'getLeaderboard',
      'entries',
      boardWith({ entries: board.entries.slice(0, 9) }),
    ],
    ['more entries than its size', 'getLeaderboard', 'entries', boardWith({ pageSize: 9 })],
    ['a page size of 51', 'getLeaderboard', 'pageSize', boardWith({ pageSize: 51, total: 10 })],
    [
      'a win rate before any series',
      'getLeaderboard',
      'entries.0.seriesPlayed',
      firstWith({ seriesPlayed: 0, latestMatchId: null }),
    ],
    [
      'a latest match before any series',
      'getLeaderboard',
      'entries.0.seriesPlayed',
      firstWith({ seriesPlayed: 0, winRate: null }),
    ],
    [
      'no win rate after a series',
      'getLeaderboard',
      'entries.0.seriesPlayed',
      firstWith({ winRate: null }),
    ],
    [
      'no latest match after a series',
      'getLeaderboard',
      'entries.0.seriesPlayed',
      firstWith({ latestMatchId: null }),
    ],
    ['a match too few', 'getLeaderboard', 'entries.0.record', recordOf(284, 31, 84)],
    ['a match too many', 'getLeaderboard', 'entries.0.record', recordOf(284, 32, 85)],
    [
      'wins that make another win rate',
      'getLeaderboard',
      'entries.0.winRate',
      recordOf(280, 35, 85),
    ],
    ['a negative count', 'getLeaderboard', 'entries.0.record.loss', recordOf(284, 117, -1)],
    [
      'a record without its draws',
      'getLeaderboard',
      'entries.0.record.draw',
      firstWith({ record: { win: 284, loss: 116 } }),
    ],
    [
      'a win rate of 101',
      'getLeaderboard',
      'entries.0.winRate',
      // With one, it would be wrong for its record too.
      firstWith({ winRate: 101, record: undefined }),
    ],
    ['a rating with a fraction', 'getLeaderboard', 'entries.0.rating', firstWith({ rating: 1.5 })],
  ])('refuses %s', (_, name, path, body) => {
    const schema: Endpoint['response']['body'] = endpoints[name].response.body;
    const issues = schema.safeParse(body).error?.issues ?? [];
    expect(issues.map((issue) => issue.path.join('.'))).toEqual([path]);
  });

  it.each([
    [0, null, 0],
    [0, 10, 0],
    [9, 10, 0],
    [10, 10, 1],
    [20, 50, 2],
    [50, 50, 5],
  ])('takes %s matches of %s with %s finished series', (matchesPlayed, matchesTotal, count) => {
    const done = ranking.series.slice(0, count);
    const body = versionWith({ status: 'ranking', matchesPlayed, matchesTotal, series: done });
    expect(endpoints.getVersion.response.body.safeParse(body).error).toBeUndefined();
  });

  it('refuses a series counted twice, in every status', () => {
    const twice = { series: [series, series] };
    for (const body of [
      versionWith({ status: 'ranking', matchesPlayed: 20, matchesTotal: 50, ...twice }),
      versionWith({ status: 'failed', ...twice }),
      rankedWith({ matchesPlayed: 20, matchesWon: 12, ...twice }),
    ]) {
      const issues = endpoints.getVersion.response.body.safeParse(body).error?.issues ?? [];
      expect(issues.map((issue) => issue.path.join('.'))).toEqual([
        'ranking.series',
        'ranking.series',
      ]);
    }
  });

  it('refuses a ranked version without series', () => {
    const body = rankedWith({ series: [], matchesPlayed: 0, matchesWon: 0 });
    expect(endpoints.getVersion.response.body.safeParse(body).success).toBe(false);
  });

  it('takes every rating change to one decimal, up to the K-factor', () => {
    const accepts = (ratingChange: number) =>
      seriesSchema.safeParse({ ...series, ratingChange }).success;
    for (let tenths = -320; tenths <= 320; tenths += 1) {
      expect([tenths, accepts(Number((tenths / 10).toFixed(1)))]).toEqual([tenths, true]);
    }
    for (const wrong of [32.1, -32.1, 5.55, 5.536, 0.05]) expect(accepts(wrong)).toBe(false);
  });

  it('takes negative ratings, which the rules allow', () => {
    expect(
      endpoints.getLeaderboard.response.body.safeParse(firstWith({ rating: -3 })).success,
    ).toBe(true);
  });
});

const worth = { win: 1, draw: 0.5, loss: 0 };

it('says of a match in a series that energy won it, or says nothing', () => {
  const [, halfway] = apiExamples.getVersion.success;
  const [series] = halfway?.ranking.series ?? [];
  if (!series) throw new Error('An example is missing.');
  const [first, ...rest] = series.matches;
  const others = rest.reduce((sum, { outcome }) => sum + worth[outcome], 0);
  const accepts = (change: object, outcome: Outcome = 'win') => {
    const matches = [{ ...first, outcome, ...change }, ...rest];
    return seriesSchema.safeParse({ ...series, matches, points: others + worth[outcome] }).success;
  };
  for (const outcome of outcomeSchema.options) {
    expect(accepts({}, outcome), outcome).toBe(true);
    // Nobody won a draw, so energy didn't decide it.
    expect(accepts({ byEnergy: true }, outcome), outcome).toBe(outcome !== 'draw');
  }
  for (const byEnergy of [false, null, 1, 'true', '', {}, []]) {
    expect(accepts({ byEnergy }), JSON.stringify(byEnergy)).toBe(false);
  }
});

it('lists a match with any outcome and reason, except a draw that energy decided', () => {
  const [list] = apiExamples.listMatches.success;
  const accepted = endReasonSchema.options.flatMap((reason) =>
    outcomeSchema.options
      .filter(
        (outcome) => matchSummarySchema.safeParse({ ...list?.matches[0], outcome, reason }).success,
      )
      .map((outcome) => `${reason} ${outcome}`),
  );
  expect(accepted.sort()).toEqual([
    ...['destroyed draw', 'destroyed loss', 'destroyed win'],
    ...['destroyed-energy loss', 'destroyed-energy win'],
    ...['turn-limit draw', 'turn-limit loss', 'turn-limit win'],
    ...['turn-limit-energy loss', 'turn-limit-energy win'],
  ]);
});
