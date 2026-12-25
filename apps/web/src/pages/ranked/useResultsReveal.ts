import { MATCHES_PER_SERIES, type Version } from '@bot-arena/contracts';
import { useEffect, useRef, useState } from 'react';
import { unseen, useShownOf } from '../../ranked/useUnseen.ts';
import { useReveal } from '../../ui/useReveal.ts';

/** In milliseconds: before each square, and before the first one of the next opponent. */
const PAUSE = 110;
const PAUSE_BETWEEN = 600;
/** Before the rating, so that the last square has a moment of its own. */
const PAUSE_LAST = 1200;

export interface ResultsReveal {
  /** How many matches the player may see, counted through all series. */
  shown: number;
  total: number;
  /** Whether the rating may be told too. That comes a moment after the last match. */
  isDone: boolean;
  /** Whether anything was still to be turned over here, so that the end is news. */
  wasHidden: boolean;
  showAll: () => void;
}

/** Turns over the results of a version that has just been ranked, unless they've been seen before. */
export function useResultsReveal(
  id: string,
  ranking: Version['ranking'] | undefined,
): ResultsReveal {
  const status = ranking?.status;
  const played = ranking?.series.flatMap(({ matches }) => matches).length ?? 0;
  const noted = useShownOf(id);
  /** What a ranking that stopped has shown. If it goes on, only the rest is new. */
  const seen = useRef(0);
  useEffect(() => {
    if (status === 'failed') {
      seen.current = played;
      unseen.note(id, played);
    }
    // Whoever sees the ranking go on hasn't seen the rest of its results.
    if (status === 'ranking') unseen.start(id, seen.current);
  }, [id, status, played]);

  const total = status === 'ranked' ? played : 0;
  /** One for each match, and one for the rating. */
  const steps = status === 'ranked' ? played + 1 : 0;
  const pauseBefore = (index: number) => {
    if (index === total) return PAUSE_LAST;
    return index % MATCHES_PER_SERIES === 0 ? PAUSE_BETWEEN : PAUSE;
  };
  const onShow = (shown: number) => {
    if (shown < steps) unseen.note(id, shown);
    else unseen.finish(id);
  };
  const known = noted === undefined ? steps : Math.min(noted, total);
  const shown = useReveal({ shown: known, total: steps, pauseBefore, onShow });
  const [wasHidden, setWasHidden] = useState(false);
  if (shown < steps && !wasHidden) setWasHidden(true);
  return {
    shown: Math.min(shown, total),
    total,
    isDone: shown >= steps,
    wasHidden,
    showAll: () => {
      onShow(steps);
    },
  };
}
