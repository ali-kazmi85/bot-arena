import { expect, it } from 'vitest';
import type { Clock } from './clock.ts';
import { Loader, type Failure } from './loader.ts';

type Answer = { value: string; refusal?: never } | { refusal: Failure };

/** A server whose answers come when the test says, and a clock that moves only then. */
function setUp() {
  let now = 0;
  let timers: { at: number; done: () => void }[] = [];
  const open: { key: string; signal: AbortSignal; answer: (answer: Answer) => Promise<void> }[] =
    [];
  const asked: string[] = [];
  const clock: Clock = {
    isHidden: () => false,
    now: () => now,
    wait: (milliseconds, done) => {
      const timer = { at: now + milliseconds, done };
      timers.push(timer);
      return () => (timers = timers.filter((other) => other !== timer));
    },
  };
  const loader = new Loader<string, Failure>(clock, (key, signal) => {
    asked.push(key);
    const { promise, resolve } = Promise.withResolvers<Answer>();
    const answer = async (value: Answer) => {
      open.splice(0, 1);
      resolve(value);
      await new Promise((done) => setImmediate(done));
    };
    open.push({ key, signal, answer });
    return promise;
  });
  const pass = (milliseconds: number) => {
    now += milliseconds;
    const due = timers.filter(({ at }) => at <= now);
    timers = timers.filter(({ at }) => at > now);
    for (const { done } of due) done();
  };
  const answer = async (value: Answer) => {
    expect(open).toHaveLength(1);
    await open[0]?.answer(value);
  };
  return { loader, asked, open, answer, pass, waiting: () => timers.length };
}
const nothing = () => {};

it('keeps what was there until the next one comes, and asks for nothing twice', async () => {
  const { loader, asked, answer } = setUp();
  loader.want('1');
  expect(asked).toEqual([]);
  const leave = loader.subscribe(nothing);
  expect(loader.getSnapshot()).toMatchObject({ key: '1', shown: null, isAsking: true });
  await answer({ value: 'one' });
  loader.want('1');
  loader.want('2');
  expect(loader.getSnapshot()).toMatchObject({ key: '2', shown: { key: '1', value: 'one' } });
  await answer({ value: 'two' });
  expect(loader.getSnapshot()).toEqual({
    key: '2',
    visit: '',
    shown: { key: '2', value: 'two' },
    isCurrent: true,
    refusal: null,
    isAsking: false,
  });
  // As when React runs an effect twice.
  leave();
  loader.subscribe(nothing);
  expect(asked).toEqual(['1', '2']);
});

it('has one request at a time, and an old answer never takes the place of a newer page', async () => {
  const { loader, asked, answer } = setUp();
  const seen: unknown[] = [];
  loader.subscribe(() => seen.push(loader.getSnapshot().shown?.value));
  for (let page = 1; page <= 30; page += 1) loader.want(String(page));
  expect(asked).toEqual(['1']);
  await answer({ value: 'old' });
  expect(asked).toEqual(['1', '30']);
  await answer({ value: 'new' });
  expect(seen).not.toContain('old');
  expect(loader.getSnapshot().shown).toEqual({ key: '30', value: 'new' });

  // There and back while something is on its way.
  loader.want('31');
  loader.want('30');
  await answer({ value: 'far' });
  expect(asked).toEqual(['1', '30', '31']);
  expect(loader.getSnapshot()).toMatchObject({ shown: { key: '30' }, isAsking: false });
});

it('stops when nobody is there any more, and starts again if someone comes back', async () => {
  const { loader, asked, open, answer, waiting } = setUp();
  const leave = loader.subscribe(nothing);
  loader.want('1');
  const [first] = open;
  leave();
  expect(first?.signal.aborted).toBe(true);
  await answer({ value: 'late' });
  expect(loader.getSnapshot().shown).toBeNull();
  const leaveAgain = loader.subscribe(nothing);
  expect(asked).toEqual(['1', '1']);
  await answer({ refusal: { error: 'rate-limited', retryAfter: 5 } });
  expect(waiting()).toBe(1);
  leaveAgain();
  expect(waiting()).toBe(0);
});

it('waits for `retry` after a failure, and says why until there is an answer', async () => {
  const { loader, asked, answer, waiting } = setUp();
  loader.subscribe(nothing);
  loader.want('1');
  await answer({ refusal: { error: 'internal' } });
  expect(waiting()).toBe(0);
  const failed = { refusal: { error: 'internal' }, isAsking: false };
  expect(loader.getSnapshot()).toMatchObject(failed);
  loader.retry();
  loader.retry();
  expect(asked).toEqual(['1', '1']);
  expect(loader.getSnapshot()).toMatchObject({ ...failed, isAsking: true });
  await answer({ value: 'one' });
  expect(loader.getSnapshot()).toMatchObject({ refusal: null, shown: { value: 'one' } });
  loader.retry();
  expect(asked).toHaveLength(2);
  // Another page starts without the trouble of the last one.
  loader.want('2');
  await answer({ refusal: { error: 'no-answer' } });
  loader.want('3');
  expect(loader.getSnapshot().refusal).toBeNull();
});

it('leaves the server alone for as long as it asks, whatever is wanted meanwhile', async () => {
  const { loader, asked, answer, pass } = setUp();
  loader.subscribe(nothing);
  loader.want('1');
  // Even if it says so about a page that isn't wanted any more.
  loader.want('2');
  const refusal = { error: 'rate-limited', retryAfter: 9 };
  await answer({ refusal });
  loader.retry();
  loader.want('3');
  pass(8_999);
  loader.want('4');
  loader.retry();
  expect(asked).toEqual(['1']);
  expect(loader.getSnapshot().refusal).toEqual(refusal);
  pass(1);
  expect(asked).toEqual(['1', '4']);
  // Without a time, it waits longer and longer.
  for (const pause of [2_000, 4_000]) {
    await answer({ refusal: { error: 'rate-limited' } });
    pass(pause - 1);
    const { length } = asked;
    pass(1);
    expect(asked).toHaveLength(length + 1);
  }
  await answer({ value: 'four' });
  expect(loader.getSnapshot()).toMatchObject({ refusal: null, shown: { value: 'four' } });
});

it('loads the same thing again for another visit, and keeps showing it meanwhile', async () => {
  const { loader, asked, answer } = setUp();
  loader.subscribe(nothing);
  loader.want('1', 'a');
  await answer({ value: 'one' });
  loader.want('1', 'a');
  expect(asked).toEqual(['1']);
  loader.want('1', 'b');
  const shown = { key: '1', value: 'one' };
  expect(loader.getSnapshot()).toMatchObject({ shown, isCurrent: false, isAsking: true });
  // Wanted anew while it's on its way: that answer may be from before what changed.
  loader.want('1', 'c');
  await answer({ value: 'old' });
  expect(loader.getSnapshot()).toMatchObject({ shown, isCurrent: false });
  await answer({ value: 'new' });
  expect(loader.getSnapshot()).toMatchObject({ shown: { value: 'new' }, isCurrent: true });
  expect(asked).toEqual(['1', '1', '1']);
  // Another page is no second request for the one before.
  loader.want('2', 'd');
  await answer({ value: 'two' });
  expect(asked).toHaveLength(4);
});

it('stays on a failure while it asks anew, and never sooner than the server allows', async () => {
  const { loader, asked, answer, pass } = setUp();
  loader.subscribe(nothing);
  loader.want('1', 'a');
  await answer({ refusal: { error: 'internal' } });
  loader.want('1', 'b');
  expect(asked).toHaveLength(2);
  expect(loader.getSnapshot()).toMatchObject({ refusal: { error: 'internal' }, isAsking: true });
  await answer({ refusal: { error: 'rate-limited', retryAfter: 5 } });
  loader.want('1', 'c');
  expect(asked).toHaveLength(2);
  pass(5_000);
  expect(asked).toHaveLength(3);
});
