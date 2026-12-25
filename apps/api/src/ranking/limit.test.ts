import { setImmediate } from 'node:timers/promises';
import { describe, expect, it, vi } from 'vitest';
import { createLimit, createLine } from './limit.ts';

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

describe('a line', () => {
  const stay = () => new AbortController().signal;
  /** What is said at once, or else that it's waiting. */
  const atOnce = <T>(said: Promise<T>) => Promise.race([said, setImmediate('waiting' as const)]);

  it('refuses whoever comes when it is full, and takes the others in order', async () => {
    const inLine = createLine(2, 3);
    const gates = Array.from({ length: 5 }, () => Promise.withResolvers<undefined>());
    const started: number[] = [];
    const all = gates.map(({ promise }, index) =>
      inLine(async () => {
        started.push(index);
        await promise;
        if (index === 1) throw new Error('This one fails');
        return index;
      }, stay()),
    );
    expect(await atOnce(inLine(() => Promise.resolve(9), stay()))).toBe('full');
    expect(started).toEqual([0, 1]);
    for (const { resolve } of gates) resolve(undefined);
    const results = await Promise.allSettled(all);
    expect(results.map((result) => ('value' in result ? result.value : 'failed'))).toEqual([
      ...[0, 'failed', 2, 3, 4],
    ]);
    expect(started).toEqual([0, 1, 2, 3, 4]);
    expect(await inLine(() => Promise.resolve(9), stay())).toBe(9);
  });

  it('frees the place of whoever goes, at every moment', async () => {
    let state = 5;
    const random = (below: number) => (state = (state * 48_271) % 2_147_483_647) % below;
    for (let round = 0; round < 300; round += 1) {
      const [free, places] = [1 + random(3), random(4)];
      const inLine = createLine(free, places);
      let running = 0;
      const results = [];
      for (let index = 0; index < 20; index += 1) {
        const leaving = new AbortController();
        if (random(5) === 0) leaving.abort();
        const result = inLine(async () => {
          running += 1;
          expect(running).toBeLessThanOrEqual(free);
          for (let turns = random(3); turns > 0; turns -= 1) await setImmediate();
          running -= 1;
          if (random(6) === 0) throw new Error('This one fails');
          return 'done';
        }, leaving.signal);
        results.push(result.catch(() => 'failed'));
        if (random(3) === 0)
          void setImmediate().then(() => {
            leaving.abort();
          });
        if (random(3) === 0) await setImmediate();
      }
      await Promise.all(results);
      // As many as at the start can run at once and wait, and no more.
      const { promise: gate, resolve } = Promise.withResolvers<undefined>();
      const last = Array.from({ length: free + places }, () => inLine(() => gate, stay()));
      expect(await atOnce(inLine(() => gate, stay()))).toBe('full');
      resolve(undefined);
      expect(new Set(await Promise.all(last))).toEqual(new Set([undefined]));
    }
  });

  it('never runs for someone who left it, and lets the next one in', async () => {
    const inLine = createLine(1, 1);
    const { promise: gate, resolve } = Promise.withResolvers<undefined>();
    const first = inLine(() => gate, stay());
    const leaving = new AbortController();
    const run = vi.fn(() => Promise.resolve());
    const left = inLine(run, leaving.signal);
    expect(await atOnce(inLine(run, stay()))).toBe('full');
    leaving.abort();
    expect(await atOnce(left)).toBe('gone');
    const next = inLine(() => Promise.resolve('next'), stay());
    resolve(undefined);
    await first;
    expect(await next).toBe('next');
    expect(run).not.toHaveBeenCalled();
  });
});
