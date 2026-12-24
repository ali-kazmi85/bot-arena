import { expect, it } from 'vitest';
import { ignoreHeldEnter } from './handover.ts';

it('stops only a repeated Enter', () => {
  const isStopped = (repeat: boolean, key: string) => {
    let stopped = false;
    const event = { repeat, key, preventDefault: () => (stopped = true) };
    ignoreHeldEnter(event as unknown as Parameters<typeof ignoreHeldEnter>[0]);
    return stopped;
  };
  expect([isStopped(true, 'Enter'), isStopped(false, 'Enter'), isStopped(true, 'a')]).toEqual([
    true,
    false,
    false,
  ]);
});
