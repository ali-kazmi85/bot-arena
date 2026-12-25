import { MATCHES_PER_SERIES, type Version } from '@bot-arena/contracts';
import { useEffect, useRef, useState } from 'react';
import { unseen, useShownOf } from '../../ranked/useUnseen.ts';
import { useReveal } from '../../ui/useReveal.ts';

/** In milliseconds: before each square, and before the first one of the next opponent. */
const PAUSE = 110;
const PAUSE_BETWEEN = 600;
const pauseBefore = (index: number) => (index % MATCHES_PER_SERIES === 0 ? PAUSE_BETWEEN : PAUSE);

export interface ResultsReveal {
  /** How many matches the player may see, counted through all series. */
  shown: number;
  total: number;
  showAll: () => void;
}

/** Turns over the results of a version that has just been ranked, unless they've been seen before. */
export function useResultsReveal(id: string, ranking: Version['ranking'] | undefined) {
  const status = ranking?.status;
  const played = ranking?.series.flatMap(({ matches }) => matches).length ?? 0;
  const noted = useShownOf(id);
  /** What a ranking that stopped has shown. If it goes on, only the rest is new. */
  const seen = useRef(0);
  useEffect(() => {
    if (status === 'failed') {
      seen.current = played;
      if (unseen.shownOf(id) !== undefined) unseen.note(id, played);
    }
    // Whoever sees the ranking go on hasn't seen the rest of its results.
    if (status === 'ranking') unseen.note(id, seen.current);
  }, [id, status, played]);

  const total = status === 'ranked' ? played : 0;
  const onShow = (shown: number) => {
    if (shown < total) unseen.note(id, shown);
    else unseen.finish(id);
  };
  const known = status === 'ranked' ? Math.min(noted ?? total, total) : 0;
  const shown = useReveal({ shown: known, total, pauseBefore, onShow });
  /** Whether any were still to be turned over here, so that their end is news. */
  const [wasHidden, setWasHidden] = useState(false);
  if (shown < total && !wasHidden) setWasHidden(true);
  const reveal: ResultsReveal = {
    shown,
    total,
    showAll: () => {
      onShow(total);
    },
  };
  return { reveal, wasHidden };
}
