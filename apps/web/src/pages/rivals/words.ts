import { isWonByEnergy } from '@bot-arena/contracts';
import {
  countShown,
  hasBeaten,
  rivalOf,
  shownOf,
  type Challenge,
} from '../../practice/challenge.ts';
import { nextRival, type Beaten } from '../../practice/rivalProgress.ts';
import { STARTS } from '../../practice/startTest.ts';
import { countText, energyNote, outcomes, plural } from '../../ranked/words.ts';

/** What a rival asks for. */
export const targetText = (target: number) => `Win ${target} of ${STARTS} starts`;

/**
 * How a challenge is going. Until every result has been turned over, it only says what those that
 * have been turned over say, and that the others are left.
 */
export function challengeText(challenge: Challenge, beaten: Beaten): string {
  const { name, target } = rivalOf(challenge);
  const count = countShown(challenge);
  const isBeaten = hasBeaten(challenge);
  if (isBeaten === null) {
    const last = shownOf(challenge).at(-1);
    const news = last ? `${outcomes[last.outcome].word}. ` : '';
    const left = STARTS - challenge.shown;
    return `${news}${plural(count.win, 'win')} so far, ${target} needed. ${plural(left, 'start')} left.`;
  }
  if (!isBeaten) {
    const short = target - count.win;
    return `${countText(count)}. That’s ${plural(short, 'win')} short of the ${target} it takes to beat ${name}. Change your bot, then try again from ten new starts.`;
  }
  // The page can be a moment behind.
  const next = nextRival(new Set([...beaten, challenge.opponent]));
  const after = next ? `${next.name} is the next rival.` : 'You’ve beaten every rival.';
  return `${countText(count)}. You beat ${name}! ${after} The replays show ${name}’s script now.`;
}

/** How many of the results that have been seen were decided by energy. `null` before the end. */
export function challengeNote(challenge: Challenge): string | null {
  if (hasBeaten(challenge) === null) return null;
  return energyNote(challenge.starts.filter(({ reason }) => isWonByEnergy(reason)).length);
}
