// The parts of the app that are downloaded on their own.
export const loadWorkshop = () => import('./pages/workshop/WorkshopPage.tsx');
export const loadRivals = () => import('./pages/rivals/RivalsPage.tsx');
export const loadReplays = () => import('./pages/replays/index.ts');
export const loadLeaderboard = () => import('./pages/leaderboard/LeaderboardPage.tsx');
export const loadRanked = () => import('./pages/ranked/index.ts');
export { loadArena } from './replay/arena3d/load.ts';

/**
 * Downloads what the player is likely to open next, and every font, so that practice matches go on
 * working without a connection. If it fails, opening that part tries again and explains itself.
 */
export function fetchAhead(...parts: (() => Promise<unknown>)[]): void {
  const fonts = [...document.fonts].map((font) => () => font.load());
  for (const load of [...parts, ...fonts]) load().catch(() => undefined);
}
