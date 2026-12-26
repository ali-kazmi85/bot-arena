import {
  isWonByEnergy,
  MAX_INSTRUCTIONS,
  type BotId,
  type EventLog,
  type IdleReason,
  type MatchEvent,
  type MatchState,
  type MoveFailure,
} from '@bot-arena/contracts';
import { energyText } from '../ranked/words.ts';
import type { Cast } from './cast.ts';
import { botIn, otherBot } from './turnView.ts';

/** Part of a sentence. A bot's name stays apart, so that it can be colored and never mixes with the rest. */
export type Part = string | { bot: BotId; name: string };
export type Sentence = Part[];

export const plainText = (sentence: Sentence) =>
  sentence.map((part) => (typeof part === 'string' ? part : part.name)).join('');

/** The words for a bot that depend on whether it's the viewer's. */
function wordsFor({ names, you }: Cast, bot: BotId) {
  const isYou = bot === you;
  const name = names[bot];
  return {
    subject: { bot, name: isYou ? 'You' : name },
    object: { bot, name: isYou ? 'you' : name },
    owner: { bot, name: isYou ? 'Your' : `${name}’s` },
    pronoun: isYou ? 'you' : 'it',
    was: isYou ? 'were' : 'was',
    has: isYou ? 'have' : 'has',
  };
}

const WASTED = 'The turn was wasted.';

const IDLE: Record<IdleReason, string> = {
  'script-ended': 'had ended',
  'instruction-limit': `ran ${MAX_INSTRUCTIONS} instructions without reaching an action`,
};

/** What stopped a move. `other` is the other bot. */
function obstacle(reason: MoveFailure, other: ReturnType<typeof wordsFor>): Sentence {
  switch (reason) {
    case 'wall':
      return ['a wall or the arena’s edge was in the way.'];
    case 'same-cell':
      return [other.object, ' tried to enter the same cell.'];
    case 'swap':
      return [other.object, ` ${other.was} coming the other way.`];
    case 'occupied':
      return [other.object, ` ${other.was} in the way.`];
  }
}

interface Context extends Pick<EventLog, 'logVersion'> {
  /** The turn's. */
  events: readonly MatchEvent[];
  /** The state before the turn. */
  before: MatchState;
}

/**
 * What an event means, in words for the player. It only says what the log does. A shot that hit is
 * told by its `hit`, so it gives `null`. That a bot was destroyed is told at the end, because it may
 * have shot at the same moment.
 */
export function sentenceFor(
  event: MatchEvent,
  { events, before, logVersion }: Context,
  cast: Cast,
): Sentence | null {
  if (event.type === 'match-end') return endSentence(event, logVersion, cast);
  const { subject, owner, pronoun, has } = wordsFor(cast, event.bot);
  const other = wordsFor(cast, otherBot(event.bot));
  switch (event.type) {
    case 'shot': {
      const isHit = events.some((other) => other.type === 'hit' && other.bot !== event.bot);
      return isHit ? null : [subject, ' shot, but hit nothing.'];
    }
    case 'hit': {
      const damage = botIn(before, event.bot).health - event.health;
      const { object } = wordsFor(cast, event.bot);
      return [other.subject, ' shot ', object, ` for ${damage} damage.`];
    }
    case 'turn':
      return [subject, ` turned to face ${event.facing}.`];
    case 'move':
      return [subject, ` moved ${botIn(before, event.bot).facing}.`];
    case 'move-failed':
      return [subject, ' tried to move, but ', ...obstacle(event.reason, other), ` ${WASTED}`];
    case 'pickup':
      return [subject, ` picked up energy and now ${has} ${event.health} health.`];
    case 'idle':
      return [owner, ` script ${IDLE[event.reason]}, so ${pronoun} did nothing.`];
  }
}

/** Why nobody won. A log of version 1 is from before energy broke ties, so it isn't mentioned. */
const DRAWS = {
  1: {
    destroyed: 'Both bots were destroyed, so it’s a draw.',
    'turn-limit': 'The turn limit was reached with equal health, so it’s a draw.',
  },
  2: {
    destroyed: 'Both bots were destroyed, and both had taken equal energy, so it’s a draw.',
    'turn-limit':
      'The turn limit was reached with equal health, and both bots had taken equal energy, so it’s a draw.',
  },
} as const;

/** Why energy decided it. The log's schema makes sure that such a match has a winner. */
function energySentence(winner: BotId | null, cast: Cast): Sentence {
  if (winner === null) return [];
  const { subject, pronoun } = wordsFor(cast, winner);
  return [subject, ` had taken more energy, so ${pronoun} won.`];
}

/** How a match ended, and why. */
export function endSentence(
  { winner, reason }: Pick<EventLog['result'], 'winner' | 'reason'>,
  logVersion: EventLog['logVersion'],
  cast: Cast,
): Sentence {
  switch (reason) {
    case 'destroyed': {
      if (winner === null) return [DRAWS[logVersion][reason]];
      const { subject, was } = wordsFor(cast, otherBot(winner));
      return [subject, ` ${was} destroyed, so `, wordsFor(cast, winner).object, ' won.'];
    }
    case 'turn-limit':
      return winner === null
        ? [DRAWS[logVersion][reason]]
        : [wordsFor(cast, winner).subject, ' won with more health at the turn limit.'];
    case 'destroyed-energy':
      return ['Both bots were destroyed. ', ...energySentence(winner, cast)];
    case 'turn-limit-energy':
      return ['The turn limit was reached with equal health. ', ...energySentence(winner, cast)];
  }
}

/**
 * Everything that happened in a turn, in the order that it did, or what `isTold` allows of it. Turn 0
 * is the start.
 */
export function accountOf(
  { logVersion, turns, initialState }: Pick<EventLog, 'logVersion' | 'turns' | 'initialState'>,
  turn: number,
  cast: Cast,
  isTold: (event: MatchEvent) => boolean = () => true,
): Sentence[] {
  const logged = turns[turn - 1];
  if (!logged) return [['The bots are in place. Nothing has happened yet.']];
  const before = turns[turn - 2]?.state ?? initialState;
  const context = { events: logged.events, before, logVersion };
  return logged.events.flatMap((event) => {
    const sentence = isTold(event) ? sentenceFor(event, context, cast) : null;
    return sentence ? [sentence] : [];
  });
}

/** The heading over a replay, as in “You lost to Sentry on turn 25”. */
export function resultHeading(
  { result: { winner, reason, turns } }: Pick<EventLog, 'result'>,
  cast: Cast,
): Sentence {
  const first = cast.you ?? winner ?? 'A';
  const { subject } = wordsFor(cast, first);
  const { object } = wordsFor(cast, otherBot(first));
  const when = ` on turn ${turns}`;
  if (winner === null) {
    return cast.you
      ? [subject, ' drew with ', object, when]
      : [subject, ' and ', object, ` drew${when}`];
  }
  const isWin = winner === first;
  const why = isWonByEnergy(reason) ? energyText[isWin ? 'win' : 'loss'] : '';
  return [subject, isWin ? ' beat ' : ' lost to ', object, when + why];
}
