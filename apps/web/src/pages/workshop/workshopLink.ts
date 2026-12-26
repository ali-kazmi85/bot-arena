import { findBuiltInBot, type BuiltInBot, type BuiltInBotId } from '@bot-arena/script/bots';
import type { PracticeSetup } from '../../practice/setup.ts';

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

/**
 * What “Edit line N” in a replay asks the script to open at. It's in the history entry, not in the
 * address, because it's only about that one visit.
 */
export interface EditRequest {
  /** The node, by the ID it had in the match. */
  node: number;
  /** Where it was in the text of the match, both counted from 1. */
  line: number;
  column: number;
  /** What that line said. */
  was: string;
  /** Whether the script was different by the time the player followed the link. */
  hasChanged: boolean;
}

const isPlace = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0;

/** Reads a history entry, like `readBotLinkState`. */
export function readEditRequest(state: unknown): EditRequest | null {
  const edit = typeof state === 'object' && state && 'edit' in state ? state.edit : null;
  if (typeof edit !== 'object' || edit === null) return null;
  const { node, line, column, was, hasChanged } = edit as Partial<Record<string, unknown>>;
  if (!isPlace(node) || !isPlace(line) || !isPlace(column)) return null;
  if (typeof was !== 'string' || typeof hasChanged !== 'boolean') return null;
  return { node, line, column, was, hasChanged };
}

/** The history entry of a script that just ran: Back then starts the practice panel with the same. */
export function stateAfterRun(state: unknown, practice: PracticeSetup) {
  const script = readBotLinkState(state);
  return script === null ? { practice } : { script, practice };
}

/**
 * Notes in the history entry of the open page what the practice panel has, for Back or a reload. The
 * router would do that only as another visit, so this changes just its part of the entry.
 */
export function noteSetup(practice: PracticeSetup) {
  const entry = window.history.state as { usr?: object | null } | null;
  try {
    window.history.replaceState({ ...entry, usr: { ...entry?.usr, practice } }, '');
  } catch {
    // Some browsers refuse too many changes in a short time. The entry keeps what it had.
  }
}

/** What the entry of the open page has by now. The router only knows it as it was when it opened. */
export const notedState = () => (window.history.state as { usr?: unknown } | null)?.usr;

export function readWorkshopLink(search: URLSearchParams): WorkshopRequest {
  const id = search.get('script');
  if (id !== null) return { kind: 'script', id };
  const botId = search.get('bot');
  const bot = findBuiltInBot(botId);
  if (!bot) return botId ? { kind: 'unknown-bot' } : { kind: 'list' };
  const editor = editors.find((name) => name === search.get('editor'));
  return editor ? { kind: 'open', bot, editor } : { kind: 'choose-editor', bot };
}
