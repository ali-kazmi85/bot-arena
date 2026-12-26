import type { z } from 'zod';
import type {
  ApiError,
  EndpointName,
  endpoints,
  LeaderboardEntry,
  Me,
  Outcome,
  Player,
  RequestPart,
  Series,
  Version,
} from '../src/index.ts';
import { matchFixtures } from './matches.ts';

type Endpoints = typeof endpoints;
type Examples = {
  [Name in EndpointName]: {
    request: { params?: unknown; query?: unknown; body?: unknown };
    /** What a successful response's body can look like. */
    success: z.infer<Endpoints[Name]['response']['body']>[];
    errors: Record<Endpoints[Name]['errors'][number], ApiError>;
  };
};

const { log, scripts, traces } = matchFixtures['full-match'];

/** A made-up ID. Each kind of thing has its own first digit. */
const id = (kind: number, number: number) =>
  `${kind}0000000-0000-4000-8000-${String(number).padStart(12, '0')}`;

let players = 0;
const player = (name: string, builtIn = false): Player => ({
  id: id(1, (players += 1)),
  name,
  builtIn,
});
const nightshift = player('nightshift');
const kilovolt = player('kilovolt');
const parseError = player('parse_error');
const rustbelt = player('rustbelt');
const loopback = player('loopback');
const deadreckon = player('deadreckon');
const hunter = player('Hunter', true);

const outcomes = { W: 'win', D: 'draw', L: 'loss' } as const satisfies Record<string, Outcome>;
let matches = 0;
const series = (
  opponent: Player,
  opponentRating: number,
  letters: string,
  points: number,
  ratingChange: number,
): Series => ({
  opponent,
  opponentRating,
  matches: letters.split(' ').map((letter) => ({
    id: id(3, (matches += 1)),
    outcome: outcomes[letter as keyof typeof outcomes],
  })),
  points,
  ratingChange,
});

/** The results in `06-ranked-result.png`. */
const rankedSeries = [
  series(kilovolt, 1216, 'W W D L W W L W L W', 6.5, 5.5),
  series(parseError, 1188, 'W L W W W L W W L W', 7, 5.6),
  series(rustbelt, 1231, 'L W L D L W L D W L', 4, -2.3),
  series(loopback, 1174, 'W W D W W L W D W W', 8, 8),
  series(deadreckon, 1240, 'L W W D L W L W W L', 5.5, 2.7),
];

const version: Version = {
  id: id(2, 1),
  number: 1,
  botName: 'Hunter',
  active: true,
  script: scripts.A,
  ranking: {
    status: 'ranked',
    matchesPlayed: 50,
    matchesWon: 28,
    ratingBefore: 1200,
    ratingAfter: 1220,
    rank: 9,
    series: rankedSeries,
  },
};
const justSubmitted: Version = {
  ...version,
  ranking: { status: 'ranking', matchesPlayed: 0, matchesTotal: null, series: [] },
};
const halfway: Version = {
  ...version,
  ranking: {
    status: 'ranking',
    matchesPlayed: 23,
    matchesTotal: 50,
    series: rankedSeries.slice(0, 2),
  },
};
const failed: Version = {
  ...version,
  ranking: { status: 'failed', series: rankedSeries.slice(0, 2) },
};

const me: Me = {
  id: nightshift.id,
  name: nightshift.name,
  activeVersion: { id: version.id, number: 1, botName: 'Hunter', status: 'ranked' },
};
const newPlayer: Me = { id: nightshift.id, name: null, activeVersion: null };

const entry = (
  rank: number,
  who: Player,
  rating: number,
  seriesPlayed: number,
  winRate: number | null,
  [win, draw, loss]: [win: number, draw: number, loss: number],
): LeaderboardEntry => ({
  rank,
  player: who,
  rating,
  seriesPlayed,
  winRate,
  record: { win, draw, loss },
  latestMatchId: seriesPlayed > 0 ? id(4, rank) : null,
});

/** The rows in `07-leaderboard.png`, which has no wins, draws and losses. */
const topTen = [
  entry(1, player('glasswire'), 1341, 40, 71, [284, 31, 85]),
  entry(2, player('oni_circuit'), 1318, 35, 68, [238, 40, 72]),
  entry(3, player('tessellate'), 1297, 25, 66, [165, 12, 73]),
  entry(4, player('hexdump'), 1276, 30, 63, [189, 51, 60]),
  entry(5, player('saltflat'), 1262, 15, 64, [96, 0, 54]),
  entry(6, player('bitrot'), 1251, 20, 59, [118, 22, 60]),
  entry(7, deadreckon, 1237, 25, 57, [142, 38, 70]),
  entry(8, rustbelt, 1233, 20, 58, [116, 9, 75]),
  entry(9, nightshift, 1220, 5, 56, [28, 6, 16]),
  entry(10, kilovolt, 1211, 15, 52, [78, 17, 55]),
];

const withoutRecord = (listed: LeaderboardEntry): LeaderboardEntry => {
  const others = { ...listed };
  delete others.record;
  return others;
};

const invalid = (part: RequestPart, ...path: (string | number)[]) =>
  ({ error: 'invalid-request', issues: [{ part, path, problem: 'invalid' }] }) as ApiError;
const signedOut = { error: 'signed-out' } as const;
const crossSite = { error: 'cross-site' } as const;
const notFound = { error: 'not-found' } as const;
const anyErrors = {
  'rate-limited': { error: 'rate-limited' },
  internal: { error: 'internal' },
} as const;
const mismatch = { error: 'replay-mismatch' } as const;
const badBody = {
  'invalid-json': { error: 'invalid-json' },
  'body-too-large': { error: 'body-too-large' },
} as const;

/** A valid request and an example of every response, for each endpoint. */
export const apiExamples: Examples = {
  signIn: {
    request: { query: { returnTo: '/workshop/submit' } },
    success: [null],
    errors: { 'invalid-request': invalid('query', 'returnTo') },
  },
  signInCallback: {
    request: { query: { state: 'c3RhdGU', code: '4/0AbCdEf', scope: 'openid', authuser: '0' } },
    success: [null],
    errors: {},
  },
  signOut: {
    request: {},
    success: [null],
    errors: { 'cross-site': crossSite, ...anyErrors },
  },
  getMe: {
    request: {},
    success: [me, newPlayer],
    errors: { 'signed-out': signedOut, ...anyErrors },
  },
  setName: {
    request: { body: { name: 'nightshift' } },
    success: [me, { ...newPlayer, name: 'nightshift' }],
    errors: {
      ...badBody,
      'invalid-request': invalid('body', 'name'),
      'signed-out': signedOut,
      'cross-site': crossSite,
      'name-taken': { error: 'name-taken' },
      'name-reserved': { error: 'name-reserved' },
      ...anyErrors,
    },
  },
  submitVersion: {
    request: { body: { botName: 'Hunter', script: scripts.A } },
    success: [justSubmitted],
    errors: {
      ...badBody,
      'invalid-request': {
        error: 'invalid-request',
        issues: [
          { part: 'body', path: ['script', 'body', 0, 'count'], problem: 'invalid' },
          { part: 'body', path: [], problem: 'unexpected-field' },
        ],
      },
      'script-over-limit': { error: 'script-over-limit', nodes: 512, levels: 11 },
      'signed-out': signedOut,
      'cross-site': crossSite,
      'name-required': { error: 'name-required' },
      'ranking-in-progress': { error: 'ranking-in-progress', versionId: version.id },
      'daily-limit': { error: 'daily-limit', resetsAt: '2026-12-23T00:00:00.000Z' },
      ...anyErrors,
    },
  },
  getVersion: {
    request: { params: { id: version.id } },
    success: [justSubmitted, halfway, version, failed],
    errors: {
      'invalid-request': invalid('params', 'id'),
      'signed-out': signedOut,
      'not-found': notFound,
      ...anyErrors,
    },
  },
  retryRanking: {
    request: { params: { id: version.id } },
    success: [halfway],
    errors: {
      'invalid-request': invalid('params', 'id'),
      'signed-out': signedOut,
      'cross-site': crossSite,
      'not-found': notFound,
      'not-retryable': { error: 'not-retryable' },
      ...anyErrors,
    },
  },
  listMatches: {
    request: { query: { player: nightshift.id, before: id(5, 3) } },
    success: [
      {
        matches: [
          {
            id: id(5, 4),
            playedAt: '2026-12-22T10:15:00.300Z',
            bot: 'A',
            opponent: hunter,
            outcome: 'win',
            reason: 'turn-limit-energy',
            turns: 200,
          },
          {
            id: id(5, 2),
            playedAt: '2026-12-22T10:15:00.250Z',
            bot: 'B',
            opponent: kilovolt,
            outcome: 'draw',
            reason: 'turn-limit',
            turns: 200,
          },
          {
            id: id(5, 1),
            playedAt: '2026-12-22T10:15:00.200Z',
            bot: 'A',
            opponent: hunter,
            outcome: 'win',
            reason: 'destroyed',
            turns: 47,
          },
        ],
        more: false,
      },
      { matches: [], more: false },
    ],
    errors: { 'invalid-request': invalid('query', 'player'), ...anyErrors },
  },
  getMatch: {
    request: { params: { id: id(5, 1) } },
    success: [
      {
        id: id(5, 1),
        playedAt: '2026-12-22T10:15:00.200Z',
        players: { A: nightshift, B: hunter },
        log,
      },
    ],
    errors: {
      'invalid-request': invalid('params', 'id'),
      'not-found': notFound,
      'replay-mismatch': mismatch,
      ...anyErrors,
    },
  },
  getTrace: {
    request: { params: { id: id(5, 1) }, query: { bot: 'A' } },
    success: [
      {
        builtIn: false,
        versionId: version.id,
        versionNumber: version.number,
        botName: version.botName,
        script: scripts.A,
        trace: traces.A,
      },
      { builtIn: true, name: 'Hunter', script: scripts.B, trace: traces.B },
    ],
    errors: {
      'invalid-request': invalid('query', 'bot'),
      'signed-out': signedOut,
      'not-your-bot': { error: 'not-your-bot' },
      'not-found': notFound,
      'replay-mismatch': mismatch,
      ...anyErrors,
    },
  },
  getLeaderboard: {
    request: { query: { page: '1', pageSize: '10' } },
    success: [
      { page: 1, pageSize: 10, total: 12, entries: topTen },
      {
        page: 2,
        pageSize: 10,
        total: 12,
        entries: [
          entry(11, hunter, 1204, 31, 50, [155, 80, 75]),
          entry(12, player('newcomer'), 1200, 0, null, [0, 0, 0]),
        ],
      },
      { page: 3, pageSize: 10, total: 12, entries: [] },
      // For a page that doesn't ask for `record`, and from a server that doesn't have it yet.
      { page: 1, pageSize: 10, total: 12, entries: topTen.map(withoutRecord) },
    ],
    errors: { 'invalid-request': invalid('query', 'pageSize'), ...anyErrors },
  },
};
