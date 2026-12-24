import { expect, it } from 'vitest';
import { createTextCache } from './textCache.ts';

it('keeps what was used last, up to its limit', () => {
  // Each text and its key are 10 characters.
  const cache = createTextCache(30);
  for (const key of ['a', 'b', 'c']) cache.set(key, key.repeat(9));
  expect(cache.get('a')).toBe('aaaaaaaaa');
  cache.set('d', 'ddddddddd');
  expect(['a', 'b', 'c', 'd'].map(cache.get)).toEqual([
    ...['aaaaaaaaa', undefined, 'ccccccccc', 'ddddddddd'],
  ]);
  // The same key again takes no more room, and a longer text pushes out as many as it has to.
  cache.set('d', 'eeeeeeeee');
  expect(cache.get('a')).toBeDefined();
  cache.set('f', 'f'.repeat(19));
  expect(['a', 'c', 'd', 'f'].map((key) => cache.get(key)?.length)).toEqual([
    ...[9, undefined, undefined, 19],
  ]);
});

it('never holds a text that is over the limit by itself', () => {
  const cache = createTextCache(10);
  cache.set('a', 'a');
  cache.set('b', 'b'.repeat(10));
  expect([cache.get('a'), cache.get('b')]).toEqual([undefined, undefined]);
  cache.set('c', 'c');
  expect(cache.get('c')).toBe('c');
});

it('counts right, whatever is stored in whatever order', () => {
  const limit = 200;
  const cache = createTextCache(limit);
  const model = new Map<string, string>();
  const size = () => [...model].reduce((sum, [key, text]) => sum + key.length + text.length, 0);
  let random = 1;
  const next = (count: number) => (random = (random * 48_271) % 2_147_483_647) % count;
  for (let step = 0; step < 5_000; step += 1) {
    const key = String(next(20));
    const text = model.get(key);
    if (next(2) === 0) {
      expect(cache.get(key)).toBe(text);
      if (text !== undefined) model.delete(key);
      if (text !== undefined) model.set(key, text);
    } else {
      const text = 'x'.repeat(next(120));
      model.delete(key);
      model.set(key, text);
      cache.set(key, text);
      for (const oldest of model.keys()) if (size() > limit) model.delete(oldest);
    }
  }
});
