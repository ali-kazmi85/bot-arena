import {
  isWonByEnergy,
  type Program,
  type RadarResult,
  type Statement,
} from '@bot-arena/contracts';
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

/** Every list of commands in a script, from the outside in. */
function* listsIn(statements: readonly Statement[]): Generator<readonly Statement[]> {
  yield statements;
  for (const statement of statements) {
    if (statement.type === 'loop') yield* listsIn(statement.body);
    if (statement.type !== 'if') continue;
    for (const { body } of statement.branches) yield* listsIn(body);
    yield* listsIn(statement.else ?? []);
  }
}

/** Which way radar has to say for the change that a rival's hint is about. */
const sides: Partial<Record<RivalId, RadarResult>> = { patrol: 'ahead', collector: 'left' };

/**
 * What a script needs besides the rival's hint, or `null` (`docs/balance.md` has the measurements).
 * - Beside another command, the hint's change isn't enough, because the bot does both. So it's about
 *   a script like Sentry, which has no place for it yet, or one that has it as an `if` of its own.
 * - One that asks radar only what is ahead, like Charger, turns the long way round.
 */
export function extraHint(rival: RivalId, program: Program | null): string | null {
  const side = sides[rival];
  if (!program || side === undefined) return null;
  const lists = [...listsIn(program.body)];
  const asks = (statement: Statement, way: RadarResult) =>
    statement.type === 'if' &&
    statement.branches.some(
      ({ condition }) => condition.sensor === 'radar' && condition.value === way,
    );
  const all = lists.flat();
  const has = (way: RadarResult) => all.some((statement) => asks(statement, way));
  const isBeside = lists.some(
    (list) => list.length > 1 && list.some((statement) => asks(statement, side)),
  );
  // Hunter asks for every other side, so its last branch is the place for what is ahead.
  const isMissing = all.some(({ type }) => type === 'if') && !has(side) && !has('left');
  if (isBeside || isMissing) {
    return 'Make it an “else if” in your bot’s script, so that it does only that.';
  }
  const isOneSided = has('ahead') && !has('left') && !has('right');
  return rival === 'patrol' && isOneSided && all.some(({ type }) => type === 'move')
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
