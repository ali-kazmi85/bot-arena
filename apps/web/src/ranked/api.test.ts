import { apiErrors, endpoints } from '@bot-arena/contracts';
import { apiExamples } from '@bot-arena/contracts/fixtures';
import { expect, it } from 'vitest';
import { createAsk } from './api.ts';

const names = [
  ...(['getMe', 'submitVersion', 'getVersion', 'retryRanking'] as const),
  ...(['listMatches', 'getMatch', 'getTrace', 'getLeaderboard'] as const),
];
const none = { refusal: { error: 'no-answer' } };

/** Asks a server that always gives the same answer. */
const askOf = (response: () => Response | Promise<Response>, seen: unknown[] = []) =>
  createAsk((path, init) => {
    seen.push([init.method, path, init.body]);
    return Promise.resolve().then(response);
  });
const json = (body: unknown, status: number, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers });

it('gives every answer of the contract as it is', async () => {
  for (const name of names) {
    const { status } = endpoints[name].response;
    for (const value of apiExamples[name].success) {
      expect(await askOf(() => json(value, status))(name)).toEqual({ value });
    }
    for (const error of Object.values(apiExamples[name].errors)) {
      const answer = await askOf(() => json(error, apiErrors[error.error].status))(name);
      expect(answer).toEqual({ refusal: error });
    }
  }
});

it('sends an ID in the address, and a body as JSON', async () => {
  const seen: unknown[] = [];
  const ask = askOf(() => json({}, 200), seen);
  await ask('getVersion', { id: 'a/../b?c' });
  await ask('submitVersion', { body: { botName: 'é' } });
  await ask('getMe');
  await ask('getTrace', { id: 'a', query: { bot: 'A&x=é' } });
  expect(seen).toEqual([
    ['GET', '/api/versions/a%2F..%2Fb%3Fc', undefined],
    ['POST', '/api/versions', '{"botName":"é"}'],
    ['GET', '/api/me', undefined],
    ['GET', '/api/matches/a/trace?bot=A%26x%3D%C3%A9', undefined],
  ]);
});

it('asks for the wins, draws and losses of the leaderboard, and for nothing new elsewhere', async () => {
  for (const name of names) {
    let headers: unknown;
    const ask = createAsk((_, init) => {
      headers = init.headers;
      return Promise.resolve(json({}, 200));
    });
    await ask(name, name === 'submitVersion' ? { body: {} } : {});
    expect(headers, name).toEqual({
      ...(name === 'getLeaderboard' && { 'bot-arena-include': 'record' }),
      ...(name === 'submitVersion' && { 'content-type': 'application/json' }),
    });
  }
});

it('takes anything else for no answer, whatever it is', async () => {
  const [version] = apiExamples.getVersion.success;
  const strange: [string, () => Response | Promise<Response>][] = [
    ['no network', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['a page of a proxy', () => new Response('<html>', { status: 502 })],
    ['a page with 200', () => new Response('<html>')],
    ['nothing', () => new Response(null, { status: 200 })],
    ['null', () => json(null, 200)],
    ['a list', () => json([version], 200)],
    ['a missing field', () => json({ ...version, ranking: undefined }, 200)],
    ['a new field', () => json({ ...version, email: 'x' }, 200)],
    ['a wrong type', () => json({ ...version, number: '1' }, 200)],
    ['another status', () => json(version, 202)],
    ['an error of another endpoint', () => json({ error: 'not-your-bot' }, 403)],
    ['an error with another status', () => json({ error: 'not-found' }, 500)],
    ['an unknown error', () => json({ error: 'é' }, 404)],
    ['an error with more in it', () => json({ error: 'not-found', id: 1 }, 404)],
  ];
  for (const [what, response] of strange) {
    expect(await askOf(response)('getVersion'), what).toEqual(none);
  }
  const reset = () => json({ error: 'daily-limit', resetsAt: 'tomorrow' }, 429);
  expect(await askOf(reset)('submitVersion')).toEqual(none);
});

it('reads how long to wait, if it’s a whole number of seconds', async () => {
  const wait = async (value: string) => {
    const answer = await askOf(() =>
      json({ error: 'rate-limited' }, 429, { 'retry-after': value }),
    )('getVersion');
    return answer.refusal;
  };
  expect(await wait('12')).toEqual({ error: 'rate-limited', retryAfter: 12 });
  for (const value of ['0', '-1', '1.5', 'soon', 'Wed, 21 Oct 2026 07:28:00 GMT', '']) {
    expect(await wait(value), value).toEqual({ error: 'rate-limited' });
  }
});

it('passes on a match whose log is wrong, for the replay to explain, but nothing else wrong', async () => {
  const [match] = apiExamples.getMatch.success;
  if (!match) throw new Error('There is no example');
  const ask = (body: unknown) => askOf(() => json(body, 200))('getMatch');
  for (const log of [{ ...match.log, logVersion: 3 }, null, 'x', []]) {
    expect(await ask({ ...match, log })).toEqual({ value: { ...match, log } });
  }
  for (const wrong of [{ players: {} }, { script: {} }, { id: 'x' }, { playedAt: 'now' }]) {
    expect(await ask({ ...match, ...wrong })).toEqual(none);
  }
});
