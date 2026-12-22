import { builtInBots, type BuiltInBot, type BuiltInBotId } from '../../bots/builtInBots.ts';

const editors = ['blocks', 'text'] as const;
export type Editor = (typeof editors)[number];

/** What a workshop address asks for. */
export type WorkshopRequest =
  | { kind: 'open'; bot: BuiltInBot; editor: Editor }
  /** The address names no bot, or one that doesn't exist. */
  | { kind: 'choose-bot'; unknown: boolean }
  /** The bot is fine, but the editor type is missing or doesn't exist. */
  | { kind: 'choose-editor'; bot: BuiltInBot };

/** The address that opens a built-in bot in an editor. It's all a refresh or shared link needs. */
export function workshopLink(bot: BuiltInBotId, editor: Editor): string {
  return `/workshop?bot=${bot}&editor=${editor}`;
}

export function readWorkshopLink(search: URLSearchParams): WorkshopRequest {
  const botId = search.get('bot');
  const bot = builtInBots.find(({ id }) => id === botId);
  if (!bot) return { kind: 'choose-bot', unknown: Boolean(botId) };
  const editor = editors.find((name) => name === search.get('editor'));
  return editor ? { kind: 'open', bot, editor } : { kind: 'choose-editor', bot };
}
