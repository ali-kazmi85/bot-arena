import type { EventLog, MatchEvent } from '@bot-arena/contracts';
import type { Sentence } from './account.ts';
import type { Cast } from './cast.ts';
import type { Moment } from './moments.ts';
import { otherBot } from './turnView.ts';
import type { Phase } from './viewer.ts';

/*
 * What a replay says while its result is hidden. Nothing here may depend on a part of the match that
 * hasn't been shown yet.
 */

/** The heading in place of the result. */
export function versusHeading({ names, you = 'A' }: Cast): Sentence {
  const other = otherBot(you);
  return [{ bot: you, name: names[you] }, ' against ', { bot: other, name: names[other] }];
}

/** The key moments that have been shown. `seen` is the last turn that was shown to its end. */
export const momentsUntil = (moments: readonly Moment[], seen: number) =>
  moments.filter(({ turn }) => turn <= seen);

/**
 * Whether the account of a turn may tell an event by now: only once it can be seen in the arena. Until
 * the shots have landed it tells nothing at all. Without a word on a shot or a move, the player would
 * know that a hit is coming, or that the bot is about to be destroyed.
 */
export function isTold(
  { type }: MatchEvent,
  { hasActed, hasArrived }: Pick<Phase, 'hasActed' | 'hasArrived'>,
): boolean {
  switch (type) {
    case 'pickup':
      return hasArrived;
    case 'match-end':
      return false;
    default:
      return hasActed;
  }
}

/**
 * A turn that takes much room to tell, whatever happens in this match. The account keeps that room,
 * since the room for its own longest turn would say something about it.
 */
export function longTurn(log: EventLog): EventLog {
  const events = (['A', 'B'] as const).map((bot): MatchEvent => ({
    type: 'move-failed',
    bot,
    reason: 'same-cell',
  }));
  return { ...log, turns: [{ turn: 1, events, state: log.initialState }] };
}
