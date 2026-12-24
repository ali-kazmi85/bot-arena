import { DEFAULT_PAGE_SIZE, MAX_PAGE, type Leaderboard, type Me } from '@bot-arena/contracts';
import { apiExamples } from '@bot-arena/contracts/fixtures';
import { describe, expect, it } from 'vitest';
import type { Ask } from '../../ranked/api.ts';
import { findPlace, MAX_LOOKS } from './findPlace.ts';
import { improveLink } from './improveLink.ts';
import { leaderboardLink, pageOf, readPage } from './leaderboardLink.ts';

describe('the address of a page', () => {
  const read = (query: string) => readPage(new URLSearchParams(query));

  it('leads back to the page it was made for', () => {
    expect(leaderboardLink()).toBe('/leaderboard');
    for (const page of [1, 2, 10, 99, MAX_PAGE]) {
      expect(read(leaderboardLink(page).split('?')[1] ?? '')).toBe(page);
    }
    for (const [rank, page] of [
      [1, 1],
      [DEFAULT_PAGE_SIZE, 1],
      [DEFAULT_PAGE_SIZE + 1, 2],
      [100, 10],
    ] as const) {
      expect(pageOf(rank)).toBe(page);
    }
  });

  it.each([
    ...['page=', 'page=0', 'page=-1', 'page=1.5', 'page=01', 'page=1e3', 'page=%201', 'page=abc'],
    ...['page=100000', 'page=999999999999999999999', 'page=%F0%9F%A4%96', 'page=١', 'page=null'],
    ...['page=<b>', 'page=../1', 'page=0x1', 'page=1%0A', 'page=1,2', 'page=x&page=2'],
  ])('is no page at all: %s', (query) => {
    expect(read(query)).toBeNull();
  });

  it('is the first page without a number, whatever else is there', () => {
    expect(['', 'x=1', 'Page=3', 'page=1&x='].map(read)).toEqual([1, 1, 1, 1]);
  });
});

describe('finding a player', () => {
  const ladder = (total: number, isMe: (rank: number) => boolean) => {
    const asked: number[] = [];
    let open = 0;
    const ask = (async (_: string, { query }: { query: Record<string, string> }) => {
      open += 1;
      expect(open).toBe(1);
      await Promise.resolve();
      open -= 1;
      const [page, pageSize] = [Number(query['page']), Number(query['pageSize'])];
      asked.push(page);
      const before = (page - 1) * pageSize;
      const count = Math.max(0, Math.min(pageSize, total - before));
      const entries = Array.from({ length: count }, (__, index) => {
        const rank = before + index + 1;
        return { rank, player: { id: isMe(rank) ? 'me' : `other ${rank}` } };
      });
      return { value: { page, pageSize, total, entries } as Leaderboard };
    }) as unknown as Ask;
    const find = (guess: number) =>
      findPlace(ask, { playerId: 'me', guess, signal: new AbortController().signal });
    return { asked, find };
  };

  it('finds them at any place near the last known one, whatever moved', async () => {
    for (const total of [1, 49, 50, 51, 230, 400]) {
      for (let rank = 1; rank <= total; rank += 7) {
        for (const guess of [1, 25, 50, 51, 99, 230, 500]) {
          const { asked, find } = ladder(total, (at) => at === rank);
          expect(await find(guess), `${rank} of ${total} from ${guess}`).toEqual({ rank });
          expect(new Set(asked).size).toBe(asked.length);
        }
      }
    }
  });

  it('looks at the likeliest places first', async () => {
    for (const [guess, order] of [
      [215, [5, 4, 6, 3, 7]],
      [245, [5, 6, 4, 7, 3]],
      [250, [5, 6, 4, 7, 3]],
      [3, [1, 2, 3, 4, 5]],
    ] as const) {
      const { asked, find } = ladder(5000, () => false);
      await find(guess);
      expect(asked.slice(0, 5), String(guess)).toEqual(order);
    }
  });

  it('gives up after a few requests, and after the whole ladder', async () => {
    const long = ladder(5000, (rank) => rank === 4000);
    expect(await long.find(100)).toEqual({ rank: null, isAll: false });
    expect(long.asked).toHaveLength(MAX_LOOKS);
    const short = ladder(120, () => false);
    expect(await short.find(60)).toEqual({ rank: null, isAll: true });
    expect(short.asked.toSorted()).toEqual([1, 2, 3]);
    const empty = ladder(0, () => false);
    expect(await empty.find(1)).toEqual({ rank: null, isAll: true });
    expect(empty.asked).toEqual([1]);
  });

  it('stops at the first refusal', async () => {
    let asked = 0;
    const refusal = { error: 'rate-limited', retryAfter: 5 };
    const ask = (() => {
      asked += 1;
      return Promise.resolve({ refusal });
    }) as unknown as Ask;
    const { signal } = new AbortController();
    expect(await findPlace(ask, { playerId: 'me', guess: 1, signal })).toEqual({ refusal });
    expect(asked).toBe(1);
  });
});

describe('“Improve your bot”', () => {
  const example = apiExamples.getMe.success.find(({ activeVersion }) => activeVersion);
  if (!example) throw new Error('There is no example');
  const named = (botName: string | null) => {
    const activeVersion = botName === null ? null : { ...example.activeVersion, botName };
    return { kind: 'signed-in', me: { ...example, activeVersion } as Me } as const;
  };
  const visitor = { kind: 'signed-out' } as const;
  const script = (id: string, name: string) => ({ id, name });
  const mine = [script('a', 'Hunter'), script('b', 'Rush'), script('c', 'Rush')];

  it('opens the ranked bot’s script, and otherwise lets the player choose', () => {
    const to = (...about: Parameters<typeof improveLink>) => improveLink(...about).to;
    expect(to(named('Hunter'), mine)).toBe('/workshop?script=a');
    // One in blocks and one as text.
    expect(to(named('Rush'), mine)).toBe('/workshop');
    expect(to(named('Gone'), mine)).toBe('/workshop');
    expect(to(named('Gone'), mine.slice(0, 1))).toBe('/workshop?script=a');
    expect(to(named(null), mine)).toBe('/workshop');
    expect(to(visitor, mine)).toBe('/workshop');
    expect(to(visitor, mine.slice(1, 2))).toBe('/workshop?script=b');
    // In a browser without any, the results can bring the script back.
    expect(to(named('Hunter'), [])).toBe(`/ranked/${example.activeVersion?.id}`);
  });

  it('is about choosing a bot for someone who has none', () => {
    const none = { to: '/', label: 'Choose a bot' };
    for (const kind of ['signed-out', 'loading', 'unavailable'] as const) {
      expect(improveLink({ kind }, [])).toEqual(none);
    }
    expect(improveLink(named(null), [])).toEqual(none);
    expect(improveLink(named('Hunter'), mine).label).toBe('Improve your bot');
  });
});
