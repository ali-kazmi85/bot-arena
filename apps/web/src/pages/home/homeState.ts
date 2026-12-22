import { findBuiltInBot, type BuiltInBotId } from '../../bots/builtInBots.ts';

/** What the home page keeps in its history entry, so that Back, Forward and a refresh restore it. */
export interface HomeState {
  bot: BuiltInBotId;
}

/** Reads a history entry, which is empty on a first visit and may be from an older release. */
export function readHomeState(state: unknown): HomeState {
  const saved = typeof state === 'object' && state && 'bot' in state ? state.bot : undefined;
  return { bot: findBuiltInBot(saved)?.id ?? 'hunter' };
}
