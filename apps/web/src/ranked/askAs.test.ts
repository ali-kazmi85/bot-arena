import { apiExamples } from '@bot-arena/contracts/fixtures';
import { expect, it } from 'vitest';
import type { Ask } from './api.ts';
import { askAs } from './askAs.ts';

const [version] = apiExamples.getVersion.success;

it('sends nothing for a player who is gone, and drops an answer that comes too late', async () => {
  let session = 1;
  let changes = 0;
  let asked = 0;
  let during = () => {};
  const server = (() => {
    asked += 1;
    during();
    return Promise.resolve({ value: version });
  }) as unknown as Ask;
  const ask = askAs(
    server,
    () => session === 1,
    () => (changes += 1),
  );
  expect(await ask('getVersion', { id: 'x' })).toEqual({ value: version });
  expect(changes).toBe(0);
  during = () => (session = 2);
  expect(await ask('retryRanking', { id: 'x' })).toEqual({ refusal: { error: 'no-answer' } });
  expect([asked, changes]).toEqual([2, 1]);
  expect(await ask('getVersion', { id: 'x' })).toEqual({ refusal: { error: 'no-answer' } });
  expect([asked, changes]).toEqual([2, 2]);
});
