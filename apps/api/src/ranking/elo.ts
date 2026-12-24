import { K_FACTOR, MATCHES_PER_SERIES } from '@bot-arena/contracts';

/**
 * What a series adds to a player's rating and takes from the opponent's, from both ratings just
 * before it and the player's points: Elo, with the share of points won as the score. Nothing is
 * rounded, except when a rating is shown.
 */
export function ratingChange(rating: number, opponentRating: number, points: number): number {
  const expected = 1 / (1 + 10 ** ((opponentRating - rating) / 400));
  return K_FACTOR * (points / MATCHES_PER_SERIES - expected);
}
