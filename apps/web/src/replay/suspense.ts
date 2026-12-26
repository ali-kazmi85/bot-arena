import {
  botIdSchema,
  MAX_HEALTH,
  MAX_TURNS,
  type BotId,
  type MatchEvent,
  type MatchState,
} from '@bot-arena/contracts';
import { accountOf, endSentence, resultHeading, type Sentence } from './account.ts';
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

/** Ends that take the most words, for either bot and for none. */
const LONG_ENDS = [
  { winner: 'A', reason: 'turn-limit-energy' },
  { winner: 'B', reason: 'turn-limit-energy' },
  { winner: null, reason: 'turn-limit' },
] as const;

/** Every heading that takes much room, whatever happens in this match. */
export const possibleHeadings = (cast: Cast): Sentence[] =>
  LONG_ENDS.map((end) => resultHeading({ result: { ...end, turns: MAX_TURNS } }, cast));

/** What takes the most words of all that a bot can do or have done to it in a turn. */
const LONG_ACTS: ((bot: BotId) => MatchEvent[])[] = [
  (bot) => [{ type: 'move-failed', bot, reason: 'same-cell' }],
  (bot) => [{ type: 'move-failed', bot, reason: 'wall' }],
  (bot) => [{ type: 'idle', bot, reason: 'instruction-limit' }],
  (bot) => [
    { type: 'move', bot, x: 0, y: 0 },
    { type: 'pickup', bot, x: 0, y: 0, health: MAX_HEALTH },
  ],
];
const START: MatchState = {
  bots: [
    { id: 'A', x: 0, y: 0, facing: 'north', health: MAX_HEALTH },
    { id: 'B', x: 0, y: 0, facing: 'north', health: MAX_HEALTH },
  ],
  pickups: [],
};

/**
 * What a turn can take to tell, whatever happens in this match: for each bot and then for the end,
 * every account that takes much room. The page keeps the room of the highest of each, since the room
 * for this match's own turns would say something about it, and what is below would move at the end.
 */
export const possibleAccounts = (cast: Cast): Sentence[][][] => [
  ...botIdSchema.options.map((bot) =>
    LONG_ACTS.map((act) => {
      const turns = [{ turn: 1, events: act(bot), state: START }];
      return accountOf({ logVersion: 2, initialState: START, turns }, 1, cast);
    }),
  ),
  LONG_ENDS.map((end) => [endSentence(end, 2, cast)]),
];
