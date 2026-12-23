import {
  MAX_INSTRUCTIONS,
  type BotId,
  type EventLog,
  type MatchEvent,
  type MatchState,
} from '@bot-arena/contracts';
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

/**
 * What an event means, in words for the player. It only says what the log does. A shot that hit is
 * told by its `hit`, so it gives `null`.
 */
export function sentenceFor(
  event: MatchEvent,
  { events, before }: { events: readonly MatchEvent[]; before: MatchState },
  cast: Cast,
): Sentence | null {
  if (event.type === 'match-end') return endSentence(event, cast);
  const { subject, owner, pronoun, was, has } = wordsFor(cast, event.bot);
  const other = wordsFor(cast, otherBot(event.bot));
  switch (event.type) {
    case 'shot': {
      const isHit = events.some((other) => other.type === 'hit' && other.bot !== event.bot);
      return isHit ? null : [subject, ' shot, but hit nothing.'];
    }
    case 'hit': {
      const damage = botIn(before, event.bot).health - event.health;
      const { object } = wordsFor(cast, event.bot);
      const hit: Sentence = [other.subject, ' shot ', object, ` for ${damage} damage.`];
      if (event.health > 0) return hit;
      return [...hit, ' ', subject, ` ${was} destroyed before ${pronoun} could do anything else.`];
    }
    case 'turn':
      return [subject, ` turned to face ${event.facing}.`];
    case 'move':
      return [subject, ` moved ${botIn(before, event.bot).facing}.`];
    case 'move-failed':
      switch (event.reason) {
        case 'wall':
          return [
            subject,
            ` tried to move, but a wall or the arena’s edge was in the way. ${WASTED}`,
          ];
        case 'same-cell':
          return [
            subject,
            ' tried to move, but ',
            other.object,
            ` tried to enter the same cell. ${WASTED}`,
          ];
        case 'swap':
          return [
            subject,
            ' tried to move, but ',
            other.object,
            ` ${other.was} coming the other way. ${WASTED}`,
          ];
        case 'occupied':
          return [
            subject,
            ' tried to move, but ',
            other.object,
            ` ${other.was} in the way. ${WASTED}`,
          ];
      }
    // Every reason returns, but the linter can't tell.
    // eslint-disable-next-line no-fallthrough
    case 'pickup':
      return [subject, ` picked up energy and now ${has} ${event.health} health.`];
    case 'idle':
      switch (event.reason) {
        case 'script-ended':
          return [owner, ` script had ended, so ${pronoun} did nothing.`];
        case 'instruction-limit':
          return [
            owner,
            ` script ran ${MAX_INSTRUCTIONS} instructions without reaching an action, so ${pronoun} did nothing.`,
          ];
      }
  }
}

function endSentence(
  { winner, reason }: Pick<EventLog['result'], 'winner' | 'reason'>,
  cast: Cast,
): Sentence {
  const won = winner && wordsFor(cast, winner).subject;
  switch (reason) {
    case 'destroyed':
      return won ? [won, ' won.'] : ['Both bots were destroyed, so it’s a draw.'];
    case 'turn-limit':
      return won
        ? [won, ' won with more health at the turn limit.']
        : ['The turn limit was reached with equal health, so it’s a draw.'];
  }
}

/** Everything that happened in a turn, in the order that it did. Turn 0 is the start. */
export function accountOf({ turns, initialState }: EventLog, turn: number, cast: Cast): Sentence[] {
  const logged = turns[turn - 1];
  if (!logged) return [['The bots are in place. Nothing has happened yet.']];
  const context = { events: logged.events, before: turns[turn - 2]?.state ?? initialState };
  return logged.events.flatMap((event) => {
    const sentence = sentenceFor(event, context, cast);
    return sentence ? [sentence] : [];
  });
}

/** The heading over a replay, as in “You lost to Sentry on turn 25”. */
export function resultHeading({ result: { winner, turns } }: EventLog, cast: Cast): Sentence {
  const first = cast.you ?? winner ?? 'A';
  const { subject } = wordsFor(cast, first);
  const { object } = wordsFor(cast, otherBot(first));
  const when = ` on turn ${turns}`;
  if (winner === null) {
    return cast.you
      ? [subject, ' drew with ', object, when]
      : [subject, ' and ', object, ` drew${when}`];
  }
  return [subject, winner === first ? ' beat ' : ' lost to ', object, when];
}
