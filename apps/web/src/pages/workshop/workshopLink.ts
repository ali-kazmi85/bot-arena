import { findBuiltInBot, type BuiltInBot, type BuiltInBotId } from '@bot-arena/script/bots';

const editors = ['blocks', 'text'] as const;
export type Editor = (typeof editors)[number];

/** What a workshop address asks for. */
export type WorkshopRequest =
  /** One of the player's own scripts, which only their browser has. */
  | { kind: 'script'; id: string }
  | { kind: 'open'; bot: BuiltInBot; editor: Editor }
  /** The address asks for nothing, so it's the list of scripts. */
  | { kind: 'list' }
  /** The address names a bot that doesn't exist. */
  | { kind: 'unknown-bot' }
  /** The bot is fine, but the editor type is missing or doesn't exist. */
  | { kind: 'choose-editor'; bot: BuiltInBot };

/** The address that opens a built-in bot in an editor. It's all a refresh or shared link needs. */
export function workshopLink(bot: BuiltInBotId, editor: Editor): string {
  return `/workshop?bot=${bot}&editor=${editor}`;
}

/** The address of one of the player's own scripts. The ID is random and says nothing about it. */
export function scriptLink(id: string): string {
  return `/workshop?script=${encodeURIComponent(id)}`;
}

/**
 * What a bot link keeps in its history entry: the script it opened, so that a refresh or Back shows
 * that one, edits included. Opening the link again starts from the bot again.
 */
export interface BotLinkState {
  script: string;
}

/** Reads a history entry, which is empty at first and may be from an older release. */
export function readBotLinkState(state: unknown): string | null {
  const id = typeof state === 'object' && state && 'script' in state ? state.script : null;
  return typeof id === 'string' ? id : null;
}

export function readWorkshopLink(search: URLSearchParams): WorkshopRequest {
  const id = search.get('script');
  if (id !== null) return { kind: 'script', id };
  const botId = search.get('bot');
  const bot = findBuiltInBot(botId);
  if (!bot) return botId ? { kind: 'unknown-bot' } : { kind: 'list' };
  const editor = editors.find((name) => name === search.get('editor'));
  return editor ? { kind: 'open', bot, editor } : { kind: 'choose-editor', bot };
}
