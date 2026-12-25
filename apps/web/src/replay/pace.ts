import type { EventLog, MatchEvent } from '@bot-arena/contracts';

/**
 * How to play through a turn: at the speed that the player chose, quickly because nothing happens for
 * a while, or even more quickly because nothing else happens before the end.
 */
export type Pace = 'chosen' | 'quiet' | 'ending';

/**
 * How many turns come at the chosen speed before a hit or a pickup, so that there is time to see it
 * coming. A replay that begins shortly before the first hit begins as many turns before it.
 */
export const LEAD_IN = 3;
/** How many turns come at the chosen speed after one, so that there is time to take it in. */
const LEAD_OUT = 1;
/** Fewer turns than this aren't worth a change of speed. */
const SHORTEST = 3;

type Turns = Pick<EventLog, 'turns'>;

const isHit = ({ type }: MatchEvent) => type === 'hit';
const isWorthSeeing = ({ type }: MatchEvent) => type === 'hit' || type === 'pickup';

/** The pace of each turn, by its number. Turn 0 is the start. It's read from the log alone. */
export function pacesOf({ turns }: Turns): Pace[] {
  const paces = Array.from({ length: turns.length + 1 }, (): Pace => 'chosen');
  const fill = (from: number, to: number, pace: Pace) => {
    if (to - from + 1 >= SHORTEST) paces.fill(pace, from, to + 1);
  };
  // The match itself begins at the chosen speed too.
  let from = LEAD_IN + 1;
  for (const { turn, events } of turns) {
    if (!events.some(isWorthSeeing)) continue;
    fill(from, turn - LEAD_IN - 1, 'quiet');
    from = turn + LEAD_OUT + 1;
  }
  fill(from, turns.length, 'ending');
  return paces;
}

/** The turn to open a match at whose result is known: shortly before the first hit, or the start. */
export function openingTurn({ turns }: Turns): number {
  const first = turns.find(({ events }) => events.some(isHit));
  return first ? Math.max(0, first.turn - LEAD_IN - 1) : 0;
}
