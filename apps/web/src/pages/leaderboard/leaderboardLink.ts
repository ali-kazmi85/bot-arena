import { DEFAULT_PAGE_SIZE, MAX_PAGE } from '@bot-arena/contracts';

/** The page of the leaderboard that a place is on. */
export const pageOf = (rank: number) => Math.ceil(rank / DEFAULT_PAGE_SIZE);

export const leaderboardLink = (page = 1) =>
  page === 1 ? '/leaderboard' : `/leaderboard?page=${page}`;

/** The page that an address asks for, or `null` if there can't be one like that. */
export function readPage(search: URLSearchParams): number | null {
  const value = search.get('page') ?? '1';
  if (!/^[1-9]\d{0,4}$/.test(value)) return null;
  const page = Number(value);
  return page <= MAX_PAGE ? page : null;
}
