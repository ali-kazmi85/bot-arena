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
 * It says nothing when in doubt, because the wrong advice makes a good bot worse.
 * - A script that walks or turns in an `else` needs the hint's change as an `else if` before that.
 *   It's told so if it has the change as an `if` of its own, or if it never walks, like Sentry.
 * - One that asks radar only what is ahead, like Charger, turns the long way round.
 */
export function extraHint(rival: RivalId, program: Program | null): string | null {
  const side = sides[rival];
  if (!program || side === undefined) return null;
  const lists = [...listsIn(program.body)];
  const all = lists.flat();
  const asks = (statement: Statement, way: RadarResult) =>
    statement.type === 'if' &&
    statement.branches.some(
      ({ condition }) => condition.sensor === 'radar' && condition.value === way,
    );
  const walks = all.some(({ type }) => type === 'move');
  const isAlone = all.some(
    (one) => asks(one, side) && one.type === 'if' && one.branches.length === 1 && !one.else,
  );
  const actsAnyway = all.some(
    (one) =>
      one.type === 'if' &&
      !asks(one, side) &&
      one.else?.some(({ type }) => type === 'move' || type === 'turn'),
  );
  // Collector's hint is for a bot that already shoots at what is ahead. It makes others worse.
  const isReady = side === 'ahead' || all.some((one) => asks(one, 'ahead'));
  if (isReady && actsAnyway && (isAlone || !walks)) {
    return 'Put this in an “else if”, not in an “if” of its own, so that your bot does only this.';
  }
  // Beside another turn, asking doesn't help, because the bot does both.
  const looks = (way: RadarResult) =>
    lists.some(
      (list) => list.every(({ type }) => type !== 'turn') && list.some((one) => asks(one, way)),
    );
  return rival === 'patrol' && walks && looks('ahead') && !looks('left') && !looks('right')
    ? 'Your bot looks for it only by turning one way. Have it turn left instead when radar says left.'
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
