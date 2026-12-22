import { describe, expect, it } from 'vitest';
import { apiExamples } from '../../fixtures/index.ts';
import {
  apiErrors,
  endpoints,
  invalidRequest,
  MAX_BODY_BYTES,
  seriesSchema,
} from '../../src/index.ts';
import type { ApiErrorCode, Endpoint, EndpointName } from '../../src/index.ts';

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

  it('is refused without any one of its fields, or with another', () => {
    const accepted: string[] = [];
    for (const part of ownParts(copy)) {
      if (Array.isArray(part)) continue;
      for (const [key, value] of Object.entries(part)) {
        Reflect.deleteProperty(part, key);
        if (accepts()) accepted.push(`without ${key}`);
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

  const versionWith = (change: object) => ({ ...version, ranking: { ...ranking, ...change } });
  const boardWith = (change: object) => ({ ...board, ...change });
  const firstWith = (change: object) =>
    boardWith({ entries: [{ ...first, ...change }, ...board.entries.slice(1)] });

  it.each<[string, EndpointName, unknown]>([
    ['other points', 'getVersion', versionWith({ series: [{ ...series, points: 7 }] })],
    [
      '9 matches',
      'getVersion',
      versionWith({ series: [{ ...series, matches: series.matches.slice(1) }] }),
    ],
    [
      '11 matches',
      'getVersion',
      versionWith({
        series: [{ ...series, matches: [...series.matches, ...series.matches.slice(1, 2)] }],
      }),
    ],
    ['another number of wins', 'getVersion', versionWith({ matchesWon: 27 })],
    ['another number of matches', 'getVersion', versionWith({ matchesPlayed: 40 })],
    [
      'no series once ranked',
      'getVersion',
      versionWith({ series: [], matchesPlayed: 0, matchesWon: 0 }),
    ],
    [
      '6 series',
      'getVersion',
      versionWith({ series: [...ranking.series, series], matchesPlayed: 60, matchesWon: 34 }),
    ],
    [
      'matches for part of a series',
      'getVersion',
      versionWith({ status: 'ranking', matchesTotal: 45, series: [] }),
    ],
    ['a rank out of order', 'getLeaderboard', firstWith({ rank: 2 })],
    ['another page', 'getLeaderboard', boardWith({ page: 2, total: 20 })],
    ['a missing entry', 'getLeaderboard', boardWith({ entries: board.entries.slice(0, 9) })],
    ['more entries than its size', 'getLeaderboard', boardWith({ pageSize: 9 })],
    ['a page size of 51', 'getLeaderboard', boardWith({ pageSize: 51 })],
    [
      'a win rate before any series',
      'getLeaderboard',
      firstWith({ seriesPlayed: 0, latestMatchId: null }),
    ],
    [
      'a latest match before any series',
      'getLeaderboard',
      firstWith({ seriesPlayed: 0, winRate: null }),
    ],
    ['no win rate after a series', 'getLeaderboard', firstWith({ winRate: null })],
    ['no latest match after a series', 'getLeaderboard', firstWith({ latestMatchId: null })],
    ['a win rate of 101', 'getLeaderboard', firstWith({ winRate: 101 })],
    ['a rating with a fraction', 'getLeaderboard', firstWith({ rating: 1341.5 })],
  ])('refuses %s', (_, name, body) => {
    const schema: Endpoint['response']['body'] = endpoints[name].response.body;
    expect(schema.safeParse(apiExamples[name].success.at(0)).success).toBe(true);
    expect(schema.safeParse(body).success).toBe(false);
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
