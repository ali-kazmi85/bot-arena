import { findBuiltInBot } from '@bot-arena/script/bots';
import type { OpponentId } from './opponents.ts';
import { isUnlocked, type Beaten } from './rivalProgress.ts';

/**
 * What a player who never ran a match starts with: a bot that the default starter usually beats, and
 * quickly (`docs/balance.md`). The design has Sentry, which draws a third of those matches.
 */
const EASY: OpponentId = 'charger';
/** For a player who starts from that bot itself: against its twin, every match is a long draw. */
const EASY_FOR_CHARGER: OpponentId = 'sentry';

/**
 * The opponent to begin with. A returning player keeps the one they chose last, unless that is a
 * rival which is locked now, because the progress was cleared.
 */
export function firstOpponent(
  bot: { name: string; text?: string },
  last: OpponentId | undefined,
  beaten: Beaten,
): OpponentId {
  if (last !== undefined && isUnlocked(last, beaten)) return last;
  const isCharger = /^Charger( \d+)?$/.test(bot.name) || bot.text === findBuiltInBot(EASY)?.text;
  return isCharger ? EASY_FOR_CHARGER : EASY;
}
