import { setImmediate } from 'node:timers/promises';
import { playMatch } from '@bot-arena/engine';
import { builtInPrograms } from '@bot-arena/script';
import { expect, it, vi } from 'vitest';
import { playSeries } from './play.ts';

vi.mock('@bot-arena/engine', async (original) => {
  const engine = await original<typeof import('@bot-arena/engine')>();
  return { ...engine, playMatch: vi.fn(engine.playMatch) };
});

it('lets other work go on between any two matches, however many runs there are', async () => {
  const matches = Array.from({ length: 10 }, (_, index) => ({
    ...{ id: String(index), seed: `00000${index}` },
    playerBot: index % 2 === 0 ? ('A' as const) : ('B' as const),
  }));
  const { hunter, sentry } = builtInPrograms;
  const planned = { id: '', playerId: '', opponentId: '', script: hunter, opponentScript: sentry };
  const counts: number[] = [];
  const progress = { done: false };
  const others = (async () => {
    while (!progress.done) {
      counts.push(vi.mocked(playMatch).mock.calls.length);
      await setImmediate();
    }
  })();
  const go = () => Promise.resolve();
  await Promise.all(Array.from({ length: 5 }, () => playSeries({ ...planned, matches }, go)));
  progress.done = true;
  await others;
  expect(vi.mocked(playMatch)).toHaveBeenCalledTimes(50);
  const between = counts.slice(1).map((count, index) => count - (counts[index] ?? 0));
  expect(Math.max(...between)).toBe(1);
});
