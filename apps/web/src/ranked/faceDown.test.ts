import { apiExamples } from '@bot-arena/contracts/fixtures';
import type { MatchSummary } from '@bot-arena/contracts';
import { describe, expect, it, vi } from 'vitest';
import type { Ask } from './api.ts';
import { faceDownIn, loadMatches } from './faceDown.ts';

const versions = apiExamples.getVersion.success;
const ranked = versions.find(({ ranking }) => ranking.status === 'ranked');
if (!ranked) throw new Error('The example has changed');
const ids = ranked.ranking.series.flatMap(({ matches }) => matches.map(({ id }) => id));

describe('the matches that are still face down', () => {
  it.each([0, 1, 9, 10, 11, 49, 50, 51, 1000])('are those from %i on, in order', (shown) => {
    const faceDown = faceDownIn([ranked], new Map([[ranked.id, shown]]));
    expect([...faceDown.keys()]).toEqual(ids.slice(shown));
    expect(new Set(faceDown.values())).toEqual(new Set(shown < 50 ? [ranked.id] : []));
  });

  it('are none for a version that isn’t noted, and none without a version', () => {
    expect(faceDownIn([ranked], new Map()).size).toBe(0);
    expect(faceDownIn([ranked], new Map([['another', 0]])).size).toBe(0);
    expect(faceDownIn([], new Map([[ranked.id, 0]])).size).toBe(0);
  });

  it('are known for a version in any state', () => {
    for (const version of versions) {
      const matches = version.ranking.series.length * 10;
      expect(faceDownIn([version], new Map([[version.id, 0]])).size).toBe(matches);
    }
  });
});

describe('loading a list', () => {
  const { signal } = new AbortController();
  const query = { player: 'p' };
  const list = { matches: [{ id: 'm' } as MatchSummary], more: true };
  /** A server that answers with these, one for each version. */
  const setUp = (answers: Record<string, unknown>, matches: unknown = { value: list }) => {
    const asked: string[] = [];
    const ask = vi.fn((name: string, { id }: { id?: string } = {}) => {
      asked.push(id ?? name);
      return Promise.resolve(id === undefined ? matches : answers[id]);
    }) as unknown as Ask;
    return { ask, asked };
  };

  it('asks for no version if there is nothing left to see, or nothing in the list', async () => {
    const { ask, asked } = setUp({});
    expect(await loadMatches(ask, query, () => [], signal)).toEqual({
      value: { ...list, versions: [] },
    });
    const empty = { matches: [], more: false };
    const other = setUp({}, { value: empty });
    expect(await loadMatches(other.ask, query, () => ['a'], signal)).toEqual({
      value: { ...empty, versions: [] },
    });
    expect([...asked, ...other.asked]).toEqual(['listMatches', 'listMatches']);
  });

  it('asks for the versions after the list, and leaves out those of someone else', async () => {
    const { ask, asked } = setUp({
      a: { refusal: { error: 'not-found' } },
      b: { value: ranked },
      c: { refusal: { error: 'invalid-request', issues: [] } },
    });
    const loaded = await loadMatches(ask, query, () => ['a', 'b', 'c'], signal);
    expect(loaded.value?.versions).toEqual([ranked]);
    expect(asked).toEqual(['listMatches', 'a', 'b', 'c']);
  });

  it.each(['no-answer', 'internal', 'rate-limited', 'signed-out'])(
    'tells nothing if a version can’t be asked for: %s',
    async (error) => {
      const refusal = { error, retryAfter: 7 };
      const { ask } = setUp({ a: { value: ranked }, b: { refusal } });
      expect(await loadMatches(ask, query, () => ['a', 'b'], signal)).toEqual({ refusal });
    },
  );

  it('passes on why there is no list', async () => {
    const refusal = { error: 'no-answer' };
    const { ask, asked } = setUp({}, { refusal });
    expect(await loadMatches(ask, query, () => ['a'], signal)).toEqual({ refusal });
    expect(asked).toEqual(['listMatches']);
  });
});
