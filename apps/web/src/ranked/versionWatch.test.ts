import type { Version } from '@bot-arena/contracts';
import { apiExamples } from '@bot-arena/contracts/fixtures';
import { describe, expect, it } from 'vitest';
import type { Answer } from './api.ts';
import { HIDDEN_PAUSE, MAX_PAUSE, PAUSE } from './pauses.ts';
import { SLOW_AFTER, VersionWatch, type Watched } from './versionWatch.ts';

const [waiting, halfway, ranked, failed] = apiExamples.getVersion.success as [
  Version,
  Version,
  Version,
  Version,
];
const cutOff: Answer<'getVersion'> = { refusal: { error: 'no-answer' } };
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A page whose requests and pauses last until the test ends them. */
function open() {
  const asked: { answer: (answer: Answer<'getVersion'>) => Promise<void>; signal?: AbortSignal }[] =
    [];
  const pauses: { time: number; end: () => void }[] = [];
  const world = { now: 0, isHidden: false, asked, pauses };
  const watch = new VersionWatch(
    {
      ask: ((_: string, { signal }: { signal?: AbortSignal } = {}) =>
        new Promise((resolve) => {
          asked.push({
            ...(signal && { signal }),
            answer: async (answer) => {
              resolve(answer);
              await flush();
            },
          });
        })) as never,
      isHidden: () => world.isHidden,
      wait: (time, done) => {
        const pause = {
          time,
          end: () => {
            world.now += time;
            pauses.splice(pauses.indexOf(pause), 1);
            done();
          },
        };
        pauses.push(pause);
        return () => {
          if (pauses.includes(pause)) pauses.splice(pauses.indexOf(pause), 1);
        };
      },
      now: () => world.now,
    },
    waiting.id,
  );
  const seen: Watched[] = [];
  const stop = watch.subscribe(() => seen.push(watch.getSnapshot()));
  /** Answers the one request that is open. */
  const answer = async (value: Version | Answer<'getVersion'>) => {
    const [request] = asked.splice(0);
    if (!request) throw new Error('Nothing was asked');
    await request.answer('id' in value ? { value } : value);
  };
  /** Ends the one pause, and returns how long it was. */
  const pass = () => {
    expect(pauses).toHaveLength(1);
    const [pause] = pauses;
    pause?.end();
    return pause?.time;
  };
  return { world, watch, seen, stop, answer, pass };
}

describe('following a ranking', () => {
  it('asks again only a pause after the last answer, and stops at the end', async () => {
    const { world, watch, answer, pass } = open();
    expect(watch.getSnapshot()).toMatchObject({ version: null, trouble: null });
    for (const version of [waiting, halfway, halfway]) {
      expect(world.asked).toHaveLength(1);
      // However long the answer takes, nothing else is asked, whatever happens on the page.
      watch.refresh();
      expect(world.asked).toHaveLength(1);
      expect(world.pauses).toEqual([]);
      await answer(version);
      expect(watch.getSnapshot()).toMatchObject({ version, trouble: null });
      expect(world.asked).toEqual([]);
      expect(pass()).toBe(PAUSE);
    }
    await answer(ranked);
    expect(watch.getSnapshot().version).toBe(ranked);
    expect([world.asked, world.pauses]).toEqual([[], []]);

    // The tab is shown again, and it’s someone else’s by now.
    watch.refresh();
    await answer({ refusal: { error: 'not-found' } });
    expect(watch.getSnapshot()).toMatchObject({ version: null, end: 'not-found' });
    expect([world.asked, world.pauses]).toEqual([[], []]);
  });

  it('asks more slowly in a hidden tab, and at once when it’s shown', async () => {
    const { world, watch, answer, pass } = open();
    world.isHidden = true;
    await answer(halfway);
    expect(world.pauses[0]?.time).toBe(HIDDEN_PAUSE);
    world.isHidden = false;
    watch.refresh();
    expect(world.pauses).toEqual([]);
    await answer(halfway);
    expect(pass()).toBe(PAUSE);
  });

  it('keeps what it knows while the server is away, asks less and less, and goes on', async () => {
    const { watch, answer, pass } = open();
    await answer(halfway);
    pass();
    const times: (number | undefined)[] = [];
    for (let index = 0; index < 7; index += 1) {
      await answer(index % 2 ? cutOff : { refusal: { error: 'internal' } });
      expect(watch.getSnapshot()).toMatchObject({ version: halfway, trouble: 'cut-off' });
      times.push(pass());
    }
    expect(times).toEqual([1_000, 2_000, 4_000, 8_000, MAX_PAUSE, MAX_PAUSE, MAX_PAUSE]);
    await answer(ranked);
    expect(watch.getSnapshot()).toMatchObject({ version: ranked, trouble: null });

    // It starts from the short pause the next time.
    watch.refresh();
    await answer(cutOff);
    expect(pass()).toBe(PAUSE);
  });

  it('waits as long as the server asks, within reason', async () => {
    for (const [retryAfter, pause] of [
      [20, 20_000],
      [1, PAUSE],
      [1e9, 60_000],
    ] as const) {
      const { answer, pass } = open();
      await answer({ refusal: { error: 'rate-limited', retryAfter } });
      expect(pass()).toBe(pause);
    }
  });

  it('doesn’t ask before the server lets it, whatever happens on the page', async () => {
    const limited = { refusal: { error: 'rate-limited', retryAfter: 20 } } as const;
    for (const isHidden of [false, true]) {
      const { world, watch, answer, pass, stop } = open();
      await answer(halfway);
      pass();
      world.isHidden = isHidden;
      await answer(limited);
      expect(watch.getSnapshot()).toMatchObject({ version: halfway, trouble: 'rate-limited' });
      world.isHidden = false;
      world.now += 5_000;
      // The tab is shown again, and then the connection is back.
      watch.refresh();
      watch.refresh();
      expect(world.asked).toEqual([]);
      expect(world.pauses.map(({ time }) => time)).toEqual([15_000]);
      // The page is left, and React starts again.
      stop();
      expect(world.pauses).toEqual([]);
      watch.subscribe(() => undefined);
      expect(world.asked).toEqual([]);
      // What a retry said doesn't shorten it.
      watch.take(halfway);
      expect(pass()).toBe(15_000);
      await answer(ranked);
      expect(watch.getSnapshot()).toMatchObject({ version: ranked, trouble: null });
      watch.refresh();
      expect(world.asked).toHaveLength(1);
    }
    // A short wait that ends in a hidden tab doesn't make it ask more often there.
    const { world, watch, answer, pass } = open();
    world.isHidden = true;
    await answer({ refusal: { error: 'rate-limited', retryAfter: 2 } });
    expect(world.pauses[0]?.time).toBe(HIDDEN_PAUSE);
    watch.refresh();
    expect(pass()).toBe(2_000);
  });

  it('says that it’s slow only when nothing has moved for a while', async () => {
    const { world, watch, answer, pass } = open();
    const slow = () => watch.getSnapshot().isSlow;
    await answer(waiting);
    for (let time = PAUSE; time < SLOW_AFTER; time += PAUSE) {
      pass();
      await answer(waiting);
      expect(slow(), `after ${time}`).toBe(false);
    }
    pass();
    await answer(waiting);
    expect(slow()).toBe(true);
    pass();
    await answer(halfway);
    expect(slow()).toBe(false);
    world.now += SLOW_AFTER;
    pass();
    // An end is never slow.
    await answer(failed);
    expect(slow()).toBe(false);
  });

  it('ends for a visitor, someone else’s version and an address that can’t be one', async () => {
    for (const [refusal, end] of [
      [{ error: 'signed-out' }, 'signed-out'],
      [{ error: 'not-found' }, 'not-found'],
      [{ error: 'invalid-request', issues: [] }, 'not-found'],
    ] as const) {
      const { world, watch, answer, pass } = open();
      await answer(ranked);
      watch.refresh();
      await answer({ refusal } as Answer<'getVersion'>);
      expect(watch.getSnapshot()).toMatchObject({ version: null, end });
      expect([world.asked, world.pauses]).toEqual([[], []]);
      expect(pass).toThrow();
    }
  });

  it('goes on from what a retry said, and drops an older answer', async () => {
    const { world, watch, answer, pass } = open();
    await answer(failed);
    watch.refresh();
    const [old] = world.asked.splice(0);
    watch.take(halfway);
    expect(old?.signal?.aborted).toBe(true);
    await old?.answer({ value: failed });
    expect(watch.getSnapshot().version).toBe(halfway);
    pass();
    await answer(ranked);
    expect(watch.getSnapshot().version).toBe(ranked);
  });

  it('leaves nothing behind when the page is left, at any moment', async () => {
    const asking = open();
    asking.stop();
    expect(asking.world.asked[0]?.signal?.aborted).toBe(true);
    await asking.answer(halfway);
    expect(asking.seen).toEqual([]);
    expect(asking.world.pauses).toEqual([]);

    const pausing = open();
    await pausing.answer(halfway);
    pausing.stop();
    expect(pausing.world.pauses).toEqual([]);
    // React can stop listening and start again at once.
    pausing.watch.subscribe(() => undefined)();
    pausing.watch.subscribe(() => undefined);
    expect(pausing.world.asked).toHaveLength(2);
    await pausing.answer(ranked);
    expect(pausing.world.pauses).toEqual([]);
  });
});
