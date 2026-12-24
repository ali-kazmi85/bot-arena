// A page that plays matches with the game's own code for `sameLogs.spec.ts`, and shows nothing. The
// game itself never includes it.
import { serializeLog } from '@bot-arena/engine';
import { newMatch, playAgain, type PracticeMatch } from '../../src/practice/match.ts';
import type { PracticeSetup } from '../../src/practice/setup.ts';
import type { Content } from '../../src/scripts/content.ts';

export interface Match extends PracticeSetup {
  content: Content;
}

/** Runs each match and watches it, as a player does. Returns the logs as they are hashed. */
const play = (matches: Match[]) =>
  matches.map(({ content, ...setup }) => {
    const made = newMatch('a', { name: 'Mine', content }, setup);
    const played = made && playAgain(made.match);
    if (!played) throw new Error(`The match with seed ${setup.seed} can’t be played.`);
    return serializeLog(played.log);
  });

/** Watches a match as the game stored it, which also checks its checksum. */
const watch = (match: PracticeMatch) => {
  const played = playAgain(match);
  return played && serializeLog(played.log);
};

const page = { play, watch };
Object.assign(window, { practice: page });
export type PracticePage = typeof page;
