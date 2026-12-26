import {
  isWonByEnergy,
  MATCHES_PER_SERIES,
  MAX_OPPONENTS,
  type EventLog,
  type Outcome,
  type Series,
  type Version,
} from '@bot-arena/contracts';

type Result = EventLog['result'];
type Ranked = Extract<Version['ranking'], { status: 'ranked' }>;

export const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;

const suffixes = { one: 'st', two: 'nd', few: 'rd', other: 'th', zero: 'th', many: 'th' };
const ordinals = new Intl.PluralRules('en', { type: 'ordinal' });
/** 1st, 2nd, 3rd, 4th, 11th, 21st. */
export const ordinal = (rank: number) => `${rank}${suffixes[ordinals.select(rank)]}`;

const MINUS = '−';
const withMinus = (text: string) => text.replace('-', MINUS);

/** A rating, which can go below zero. */
export const ratingText = (rating: number) => withMinus(String(rating));

/** What a series did to the rating, always with a sign, unless it did nothing. */
export function changeText(change: number): string {
  const text = Math.abs(change).toFixed(1);
  if (text === '0.0') return text;
  return (change < 0 ? MINUS : '+') + text;
}

export const outcomes = {
  win: { letter: 'W', word: 'Win', words: 'Wins' },
  draw: { letter: 'D', word: 'Draw', words: 'Draws' },
  loss: { letter: 'L', word: 'Loss', words: 'Losses' },
} as const satisfies Record<Outcome, { letter: string; word: string; words: string }>;
/** In the order that they're always given in. */
export const outcomeOrder = ['win', 'draw', 'loss'] as const satisfies readonly Outcome[];

/** What follows a result that energy decided. That is never a draw. */
export const energyText: Record<Outcome, string> = {
  win: ', with more energy',
  draw: '',
  loss: ', with less energy',
};

/** How a match went, as in “Win on turn 25” or “Loss at the turn limit, with less energy”. */
export function resultText(outcome: Outcome, { reason, turns }: Pick<Result, 'reason' | 'turns'>) {
  const isDestroyed = reason === 'destroyed' || reason === 'destroyed-energy';
  const when = isDestroyed ? `on turn ${turns}` : 'at the turn limit';
  return `${outcomes[outcome].word} ${when}${isWonByEnergy(reason) ? energyText[outcome] : ''}`;
}

/** Says of several matches how many of them energy decided, or `null` if it decided none. */
export function energyNote(count: number): string | null {
  if (count === 0) return null;
  return `Energy decided ${count} of these: both bots had equal health, and the one that had taken more energy won.`;
}

/** As in “7 wins, 1 draw, 2 losses”. */
export const countText = (count: Record<Outcome, number>) =>
  outcomeOrder
    .map((outcome) => {
      const { word, words } = outcomes[outcome];
      return `${count[outcome]} ${(count[outcome] === 1 ? word : words).toLowerCase()}`;
    })
    .join(', ');

/** What follows the bot's name in the heading. */
export function headline({ ratingBefore, ratingAfter }: Ranked): string {
  const verb =
    ratingAfter > ratingBefore
      ? 'climbed to'
      : ratingAfter < ratingBefore
        ? 'dropped to'
        : 'stayed at';
  return `${verb} ${ratingText(ratingAfter)}`;
}

/** Wins, draws and losses of all matches in these series. */
export function countSeries(series: readonly Series[]): Record<Outcome, number> {
  const count = { win: 0, draw: 0, loss: 0 };
  for (const { outcome } of series.flatMap(({ matches }) => matches)) count[outcome] += 1;
  return count;
}

/** The first `shown` matches, counted through all series. */
export function firstMatches(series: readonly Series[], shown: number): Series[] {
  let left = shown;
  return series.flatMap((one) => {
    const matches = one.matches.slice(0, left);
    left -= matches.length;
    return matches.length > 0 ? [{ ...one, matches }] : [];
  });
}

/** How ranked results are going while they're turned over: only what can be seen already. */
export function countSoFar(series: readonly Series[], shown: number, total: number): string {
  const count = countText(countSeries(firstMatches(series, shown)));
  if (shown === total) return `${count}. Your rating comes next…`;
  return `${count} so far. ${total - shown} of ${total} matches left.`;
}

/**
 * What a screen reader hears while ranked results are turned over. That takes a few seconds, so there
 * is only time for one sentence at the start, one halfway, and the end.
 */
export function heardSoFar(series: readonly Series[], shown: number): string {
  const { length } = series;
  const half = Math.ceil(length / 2);
  if (half === length || shown < half * MATCHES_PER_SERIES) {
    return `Turning over ${length * MATCHES_PER_SERIES} matches.`;
  }
  return `After ${half} of ${length} opponents: ${countText(countSeries(series.slice(0, half)))}.`;
}

export function summary({ number, active }: Version, ranked: Ranked): string {
  const { matchesPlayed, ratingBefore, ratingAfter, rank, series } = ranked;
  // The first version starts the rating. Every later one goes on with what the player had.
  const whose = number === 1 ? 'Its' : 'Your';
  const rating =
    ratingBefore === ratingAfter
      ? `${whose} rating ${active ? 'is' : 'was'} still ${ratingText(ratingAfter)}`
      : `${whose} rating went from ${ratingText(ratingBefore)} to ${ratingText(ratingAfter)}`;
  // Someone's place can have changed since, but that of an older version surely is history.
  const place = `which ${active ? 'puts' : 'put'} you in ${ordinal(rank)} place`;
  return `Version ${number}: ${countText(countSeries(series))} in ${matchesPlayed} matches. ${rating}, ${place}.`;
}

/** At least as long as `countSoFar` and `summary` can be for a version, whatever its results are. */
export function longestSummary({ number }: Pick<Version, 'number'>, total: number): string {
  const count = `${total} wins, ${total} draws, ${total} losses in ${total} matches`;
  return `Version ${number}: ${count}. Your rating went from 0000 to 0000, which puts you in 0000th place.`;
}

/** Why there were fewer matches than usual, or `null` if there weren't. */
export function fewOpponents(series: readonly Series[]): string | null {
  const { length } = series;
  if (length >= MAX_OPPONENTS) return null;
  const matches = `${length * MATCHES_PER_SERIES} matches instead of ${MAX_OPPONENTS * MATCHES_PER_SERIES}`;
  if (series.every(({ opponent }) => opponent.builtIn)) {
    return `Nobody else had submitted a bot yet, so it played only the built-in bots: ${matches}.`;
  }
  return `There ${length === 1 ? 'was' : 'were'} only ${plural(length, 'other bot')} to play, so it played ${matches}.`;
}

/** Each rating is rounded to a whole number, and each change to one decimal. */
const ROUNDING = 1 + 0.05 * MAX_OPPONENTS;

/** Whether the changes don't add up, because other players' runs changed the rating too. */
export function changedElsewhere({ ratingBefore, ratingAfter, series }: Ranked): boolean {
  const sum = series.reduce((total, { ratingChange }) => total + ratingChange, 0);
  // A little more, since these sums aren't exact.
  return Math.abs(ratingAfter - ratingBefore - sum) > ROUNDING + 0.001;
}

export const othersPlayedToo =
  'Other players’ bots played yours in the meantime, which changed your rating too. So it didn’t change by exactly the sum of these.';

/** What has been played so far. */
export function progressText(played: number, total: number | null): string {
  if (total === null) return 'Choosing opponents…';
  return `${played} of ${total} matches played`;
}

/** When a moment within the next day comes, on the player's own clock. */
export function whenText(time: Date, now: Date, timeZone?: string): string {
  const day = (date: Date) => date.toLocaleDateString('en-CA', { timeZone });
  const clock = time.toLocaleTimeString('en-US', { timeZone, hour: 'numeric', minute: '2-digit' });
  return `${clock} ${day(time) === day(now) ? 'today' : 'tomorrow'}`;
}

const dates = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' });
/** A moment on the player's own clock. `null` for a number that is no time, which storage can have. */
export function dateText(time: number): string | null {
  return Number.isNaN(new Date(time).getTime()) ? null : dates.format(time);
}

/** How long to wait, for a player who can't do anything but wait. */
export function waitText(seconds: number | undefined): string {
  if (seconds === undefined || seconds > 45) return 'about a minute';
  return plural(seconds, 'second');
}
