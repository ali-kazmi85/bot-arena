import { expect, it } from 'vitest';
import { apiExamples, matchFixtures } from '../../fixtures/index.ts';
import {
  endpoints,
  MATCHES_PER_SERIES,
  MAX_LEVELS,
  MAX_NODES,
  MAX_OPPONENTS,
  MAX_VERSIONS_PER_DAY,
  measureProgram,
  STARTING_RATING,
} from '../../src/index.ts';

// Rebuilds the text of each design from contract fields and constants alone, with no arithmetic
// or game rules. Each right-hand side is copied from the PNG.

// Reads each example through its schema, so a value without a field fails here.
const me = endpoints.getMe.response.body.parse(apiExamples.getMe.success[0]);
const versions = apiExamples.getVersion.success.map((body) =>
  endpoints.getVersion.response.body.parse(body),
);
const ranked = versions.find(({ ranking }) => ranking.status === 'ranked');
if (ranked?.ranking.status !== 'ranked') throw new Error('An example is missing.');
const { ranking } = ranked;

const signed = (change: number) => (change < 0 ? '−' : '+') + Math.abs(change).toFixed(1);
const letters = { win: 'W', draw: 'D', loss: 'L' };

it('has everything in 05-submit', () => {
  const { nodes, levels } = measureProgram(matchFixtures['full-match'].scripts.B);
  const submission = endpoints.submitVersion.body.parse({
    botName: 'Hunter',
    script: matchFixtures['full-match'].scripts.B,
  });
  const { name } = endpoints.setName.body.parse(apiExamples.setName.request.body);

  expect([
    `Submit ${submission.botName} to ranked play`,
    `Within the limits: ${nodes} of ${MAX_NODES} nodes, ${levels} of ${MAX_LEVELS} levels deep`,
    name,
    `It plays up to ${MAX_OPPONENTS} close rivals.`,
    `${MATCHES_PER_SERIES} matches against each`,
    `Everyone starts at ${STARTING_RATING}.`,
    `You can submit up to ${MAX_VERSIONS_PER_DAY} versions a day.`,
  ]).toEqual([
    'Submit Hunter to ranked play',
    'Within the limits: 14 of 500 nodes, 2 of 10 levels deep',
    'nightshift',
    'It plays up to 5 close rivals.',
    '10 matches against each',
    'Everyone starts at 1200.',
    'You can submit up to 10 versions a day.',
  ]);
});

it('has everything in 06-ranked-result', () => {
  expect(me.name).toBe('nightshift');
  expect([
    `${ranked.botName} climbed to ${ranking.ratingAfter}`,
    `Version ${ranked.number} won ${ranking.matchesWon} of ${ranking.matchesPlayed} matches.`,
    `Its rating went from ${ranking.ratingBefore} to ${ranking.ratingAfter}, which puts you in ${ranking.rank}th place.`,
  ]).toEqual([
    'Hunter climbed to 1220',
    'Version 1 won 28 of 50 matches.',
    'Its rating went from 1200 to 1220, which puts you in 9th place.',
  ]);
  expect(
    ranking.series.map(({ opponent, opponentRating, matches, points, ratingChange }) => [
      opponent.name,
      opponentRating,
      matches.map(({ outcome }) => letters[outcome]).join(' '),
      `${points} of ${matches.length}`,
      signed(ratingChange),
    ]),
  ).toEqual([
    ['kilovolt', 1216, 'W W D L W W L W L W', '6.5 of 10', '+5.5'],
    ['parse_error', 1188, 'W L W W W L W W L W', '7 of 10', '+5.6'],
    ['rustbelt', 1231, 'L W L D L W L D W L', '4 of 10', '−2.3'],
    ['loopback', 1174, 'W W D W W L W D W W', '8 of 10', '+8.0'],
    ['deadreckon', 1240, 'L W W D L W L W W L', '5.5 of 10', '+2.7'],
  ]);
  // "Select any match to watch it."
  const ids = ranking.series.flatMap(({ matches }) => matches.map(({ id }) => id));
  expect(new Set(ids).size).toBe(50);
  for (const id of ids) expect(endpoints.getMatch.params.safeParse({ id }).success).toBe(true);
});

it('has everything in 07-leaderboard', () => {
  const [page, last] = apiExamples.getLeaderboard.success.map((body) =>
    endpoints.getLeaderboard.response.body.parse(body),
  );
  if (!page || !last) throw new Error('An example is missing.');
  expect(
    page.entries.map(({ rank, player, rating, seriesPlayed, winRate, latestMatchId }) => [
      rank,
      player.name + (player.id === me.id ? ' (you)' : ''),
      rating,
      seriesPlayed,
      `${winRate}%`,
      latestMatchId === null ? '' : 'Watch latest',
    ]),
  ).toEqual([
    [1, 'glasswire', 1341, 40, '71%', 'Watch latest'],
    [2, 'oni_circuit', 1318, 35, '68%', 'Watch latest'],
    [3, 'tessellate', 1297, 25, '66%', 'Watch latest'],
    [4, 'hexdump', 1276, 30, '63%', 'Watch latest'],
    [5, 'saltflat', 1262, 15, '64%', 'Watch latest'],
    [6, 'bitrot', 1251, 20, '59%', 'Watch latest'],
    [7, 'deadreckon', 1237, 25, '57%', 'Watch latest'],
    [8, 'rustbelt', 1233, 20, '58%', 'Watch latest'],
    [9, 'nightshift (you)', 1220, 5, '56%', 'Watch latest'],
    [10, 'kilovolt', 1211, 15, '52%', 'Watch latest'],
  ]);
  // The design has no draws, but the win rates are of these.
  expect(page.entries[8]?.record).toEqual({ win: 28, draw: 6, loss: 16 });
  for (const { latestMatchId } of page.entries) {
    expect(endpoints.getMatch.params.safeParse({ id: latestMatchId }).success).toBe(true);
  }
  expect(`Places ${page.entries[0]?.rank} to ${page.entries.at(-1)?.rank}`).toBe('Places 1 to 10');
  // "Previous" is off on the first page. "Next" is on until the last place is shown.
  expect([page.page > 1, (page.entries.at(-1)?.rank ?? 0) < page.total]).toEqual([false, true]);
  expect([last.page > 1, (last.entries.at(-1)?.rank ?? 0) < last.total]).toEqual([true, false]);
  // Built-in bots are marked, though the design has none.
  expect(last.entries.map(({ player }) => player.builtIn)).toEqual([true, false]);
});
