import { apiErrors } from '@bot-arena/contracts';
import { drizzle } from 'drizzle-orm/node-postgres';
import { describe, expect, it } from 'vitest';
import { createApp } from './app.ts';

const commit = 'fa1eade47b73733d6312d5abfad33ce9e4068081';

describe('GET /api/health', () => {
  it('reports the commit it was built from', async () => {
    const response = await createApp({ commit }).request('/api/health');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      status: 'ok',
      commit,
      database: 'not-configured',
      signIn: 'not-configured',
    });
  });

  it.each([
    undefined,
    '',
    ' ',
    commit.slice(1),
    `${commit}0`,
    `${commit}\n`,
    ` ${commit}`,
    commit.toUpperCase(),
    commit.replace('f', 'g'),
    'main',
    'été',
    'postgres://player:secret@db.example/arena',
  ])('reports no commit, and nothing else, when it is given %j', async (value) => {
    const response = await createApp({ commit: value }).request('/api/health');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      status: 'ok',
      commit: null,
      database: 'not-configured',
      signIn: 'not-configured',
    });
  });
});

describe('GET /api/health with a database', () => {
  it.each([
    [true, 200, { status: 'ok', commit, database: 'ok', signIn: 'not-configured' }],
    [
      false,
      503,
      { status: 'unavailable', commit, database: 'unreachable', signIn: 'not-configured' },
    ],
  ])('when it answers: %s, has the status %i', async (reachable, status, body) => {
    const database = {
      db: drizzle.mock(),
      transaction: () => Promise.reject(new Error('Health needs no transaction')),
      isReachable: () => Promise.resolve(reachable),
    };
    const response = await createApp({ commit, database }).request('/api/health');

    expect(response.status).toBe(status);
    expect(await response.json()).toEqual(body);
  });
});

it.each([
  ['GET', '/api'],
  ['GET', '/api/'],
  ['GET', '/api/nope'],
  ['GET', '/api/health/more'],
  ['GET', '/api/%E0%A4%A'],
  ['GET', '/api/été'],
  ['GET', '/API/health'],
  ['POST', '/api/health'],
  ['DELETE', '/api/nope'],
])('answers %s %s with a JSON 404', async (method, path) => {
  const response = await createApp().request(path, { method });

  expect(response.status).toBe(404);
  expect(response.headers.get('content-type')).toBe('application/json');
  expect(apiErrors['not-found'].body.parse(await response.json())).toEqual({ error: 'not-found' });
});
