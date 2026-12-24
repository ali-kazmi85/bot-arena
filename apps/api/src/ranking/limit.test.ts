import { setImmediate } from 'node:timers/promises';
import { expect, it } from 'vitest';
import { createLimit } from './limit.ts';

it('runs so many at once, and a worker’s steps before all that wait', async () => {
  const { first, later } = createLimit(2);
  const order: string[] = [];
  let running = 0;
  const task = (name: string) => async () => {
    running += 1;
    expect(running).toBeLessThanOrEqual(2);
    order.push(name);
    await setImmediate();
    running -= 1;
    if (name === 'b') throw new Error(name);
  };
  const claims = Array.from({ length: 100 }, (_, index) => later(task(`claim ${index}`)));
  const steps = [first(task('a')), first(task('b')), first(task('c'))];
  // One that fails makes room too.
  expect((await Promise.allSettled(steps)).map(({ status }) => status)).toEqual([
    'fulfilled',
    'rejected',
    'fulfilled',
  ]);
  await Promise.all(claims);
  expect(order.slice(0, 5)).toEqual(['claim 0', 'claim 1', 'a', 'b', 'c']);
  expect(order).toHaveLength(103);
  await first(task('d'));
  expect(running).toBe(0);
});
