import { endpoints } from '@bot-arena/contracts';
import { describe, expect, it } from 'vitest';
import { createApp } from './app.ts';

const site = 'https://arena.example';
const signIn = { clientId: 'id', clientSecret: 'secret', siteUrl: site };
const app = createApp({ signIn });
const ask = (method: string, path: string, headers: Record<string, string>) =>
  app.request(site + path, { method, headers });

describe('a request that changes data', () => {
  const changing = Object.values(endpoints).filter(({ method }) => (method as string) !== 'GET');

  // Also those that nobody has built yet.
  it.each([
    ...changing.map(({ method, path }) => [method, path.replace(':id', '1')] as const),
    ...(['POST', 'PUT', 'PATCH', 'DELETE'] as const).map((method) => [method, '/api/new'] as const),
  ])('%s %s is refused from another site', async (method, path) => {
    for (const headers of [
      { 'sec-fetch-site': 'cross-site' },
      { 'sec-fetch-site': 'same-site' },
      { 'sec-fetch-site': 'cross-site', origin: site },
      { 'sec-fetch-site': '' },
      { 'sec-fetch-site': 'Same-Origin' },
      { origin: 'https://evil.example' },
      { origin: 'null' },
      { origin: '' },
      { origin: 'http://arena.example' },
      { origin: 'https://arena.example:8443' },
      { origin: 'https://arena.example.evil.example' },
      { origin: 'https://evil.arena.example' },
    ]) {
      const response = await ask(method, path, headers);
      expect(response.status, JSON.stringify(headers)).toBe(403);
      expect(await response.json()).toEqual({ error: 'cross-site' });
    }
  });

  it('is let through from this site, or from a program that isn’t a browser', async () => {
    for (const headers of [
      { 'sec-fetch-site': 'same-origin' },
      { 'sec-fetch-site': 'same-origin', origin: site },
      { origin: site },
      {},
    ]) {
      expect((await ask('POST', '/api/auth/sign-out', headers)).status).toBe(204);
      expect((await ask('POST', '/api/new', headers)).status).toBe(404);
    }
  });

  it('is compared with its own address where the site has no settings', async () => {
    const plain = (origin: string) =>
      createApp().request('http://localhost:5173/api/auth/sign-out', {
        method: 'POST',
        headers: { origin },
      });
    expect((await plain('http://localhost:5173')).status).toBe(204);
    expect((await plain('http://localhost:5174')).status).toBe(403);
  });
});

it('lets another site read what is public', async () => {
  const response = await ask('GET', '/api/health', { 'sec-fetch-site': 'cross-site' });
  expect(response.status).toBe(200);
});
