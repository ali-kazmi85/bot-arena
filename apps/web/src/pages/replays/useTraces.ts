import { type BotId } from '@bot-arena/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Ask, Refusal } from '../../ranked/api.ts';
import { browserClock } from '../../ranked/clock.ts';
import { askedPause } from '../../ranked/pauses.ts';
import type { Traces } from './rankedReplay.ts';

export type Missing = Partial<Record<BotId, Refusal<'getTrace'>>>;

interface Result {
  traces: Traces;
  missing: Missing;
  /** Goes up when there is more to show. */
  round: number;
}

/**
 * The traces of the bots that the viewer may see, or why one is missing. The server plays the match
 * again for them, so they're asked for together, once, and again only when the player wants that.
 */
export function useTraces(id: string, bots: readonly BotId[], askFor: Record<BotId, Ask>) {
  const [result, setResult] = useState<Result | null>(null);
  const [isAsking, setIsAsking] = useState(false);
  const stop = useRef<(() => void) | undefined>(undefined);
  /** The server asked not to be asked before this time. */
  const notBefore = useRef(-Infinity);

  const load = useCallback(
    (wanted: readonly BotId[]) => {
      const asking = new AbortController();
      const { signal } = asking;
      const ask = async () => {
        const answers = await Promise.all(
          wanted.map(
            async (bot) =>
              [bot, await askFor[bot]('getTrace', { id, query: { bot }, signal })] as const,
          ),
        );
        if (signal.aborted) return;
        stop.current = undefined;
        const [traces, missing]: [Traces, Missing] = [{}, {}];
        for (const [bot, { value, refusal }] of answers) {
          if (value) traces[bot] = value;
          if (refusal) missing[bot] = refusal;
          if (refusal?.error !== 'rate-limited') continue;
          notBefore.current = browserClock.now() + askedPause(refusal.retryAfter);
        }
        setIsAsking(false);
        setResult((last) => ({
          traces: { ...last?.traces, ...traces },
          missing,
          round: (last?.round ?? 0) + Number(Object.keys(traces).length > 0),
        }));
      };
      const pause = Math.max(0, notBefore.current - browserClock.now());
      const stopWaiting = pause > 0 ? browserClock.wait(pause, () => void ask()) : void ask();
      stop.current = () => {
        asking.abort();
        stopWaiting?.();
      };
    },
    [id, askFor],
  );

  useEffect(() => {
    if (bots.length > 0) load(bots);
    return () => {
      stop.current?.();
      stop.current = undefined;
    };
  }, [bots, load]);

  const again = () => {
    if (stop.current || !result) return;
    setIsAsking(true);
    load(bots.filter((bot) => result.missing[bot]));
  };
  const nothing: Result = { traces: {}, missing: {}, round: 0 };
  return { result: bots.length === 0 ? nothing : result, isAsking, again };
}
