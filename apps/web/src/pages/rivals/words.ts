import { isWonByEnergy, type Condition, type Program, type Statement } from '@bot-arena/contracts';
import type { RivalId } from '@bot-arena/script/rivals';
import {
  countShown,
  hasBeaten,
  isReached,
  rivalOf,
  shownOf,
  type Challenge,
} from '../../practice/challenge.ts';
import { nextRival, type Beaten } from '../../practice/rivalProgress.ts';
import { STARTS } from '../../practice/startTest.ts';
import { countText, energyNote, outcomes, plural } from '../../ranked/words.ts';

/** What a rival asks for. */
export const targetText = (target: number) => `Win ${target} of ${STARTS} starts`;

function* conditionsIn(statements: readonly Statement[]): Generator<Condition> {
  for (const statement of statements) {
    if (statement.type === 'loop') yield* conditionsIn(statement.body);
    if (statement.type !== 'if') continue;
    for (const { condition, body } of statement.branches) {
      yield condition;
      yield* conditionsIn(body);
    }
    yield* conditionsIn(statement.else ?? []);
  }
}

/**
 * What a bot needs besides the rival's hint, or `null`. Patrol's hint alone isn't enough for one that
 * asks radar only what is ahead, as Charger does: it turns the long way round (`docs/balance.md`).
 */
export function extraHint(rival: RivalId, program: Program | null): string | null {
  if (rival !== 'patrol' || !program) return null;
  const asked = [...conditionsIn(program.body)].flatMap((condition) =>
    condition.sensor === 'radar' ? [condition.value] : [],
  );
  const isOneSided = asked.includes('ahead') && !asked.includes('left') && !asked.includes('right');
  return isOneSided && JSON.stringify(program.body).includes('"move"')
    ? 'Your bot looks for it only by turning one way. Have it turn left when radar says left, too.'
    : null;
}

/** With this many wins too few, or fewer, it was close. */
const NEAR = 2;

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
    const left = `${plural(STARTS - challenge.shown, 'start')} left.`;
    return isReached(challenge)
      ? `${news}${count.win} wins, so you’ve reached the target of ${target}! ${left}`
      : `${news}${plural(count.win, 'win')} so far, ${target} needed. ${left}`;
  }
  if (!isBeaten) {
    return `${countText(count)}. ${missText(count.win, target, name)} Change your bot, then try again from ten new starts.`;
  }
  // The page can be a moment behind.
  const next = nextRival(new Set([...beaten, challenge.opponent]));
  const after = next
    ? `${next.name} is the next rival.`
    : 'You’ve beaten every rival. In ranked play, your bot meets those of other players.';
  return `${countText(count)}. You beat ${name}! ${after} The replays show ${name}’s script now.`;
}

function missText(wins: number, target: number, name: string): string {
  const short = target - wins;
  if (wins === 0) return `No win against ${name} this time. Its hint is a good place to start.`;
  if (short <= NEAR) return `So close! ${plural(short, 'more win')} would have beaten ${name}.`;
  return `It takes ${target} wins to beat ${name}, so there’s still some way to go.`;
}

/**
 * What a screen reader hears of a challenge. A square every half second is too quick to follow, so
 * there is one sentence at the start, one halfway, and all of it at the end.
 */
export function heardText(challenge: Challenge, beaten: Beaten): string {
  if (hasBeaten(challenge) !== null) return challengeText(challenge, beaten);
  const rival = rivalOf(challenge);
  const half = STARTS / 2;
  if (challenge.shown < half) return startText(rival);
  const { win } = countShown({ ...challenge, shown: half });
  return `After ${half} matches: ${plural(win, 'win')} so far, ${rival.target} needed.`;
}

/** The same before there is any result. */
export const startText = ({ name, target }: { name: string; target: number }) =>
  `Playing ${STARTS} matches against ${name}. ${target} wins needed.`;

/** How many of the results that have been seen were decided by energy. `null` before the end. */
export function challengeNote(challenge: Challenge): string | null {
  if (hasBeaten(challenge) === null) return null;
  return energyNote(challenge.starts.filter(({ reason }) => isWonByEnergy(reason)).length);
}
