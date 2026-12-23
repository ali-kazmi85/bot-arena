import type { Program } from '@bot-arena/contracts';
import { formatProgram, MAX_TEXT_BYTES, parseScript } from '@bot-arena/script';
import type { Draft } from './draft.ts';

/** A block script is kept as its AST, with a draft while the blocks aren't a finished script. */
export interface BlockContent {
  type: 'blocks';
  /** The last finished version. */
  program: Program;
  /** Every block in the workspace, if there is something left to fix. */
  draft?: Draft;
  /** A stored draft that can't be read, as it was. It's kept until the player's next change. */
  lostDraft?: unknown;
}

/** A text script is kept as exactly what the player typed. */
export type Content = BlockContent | { type: 'text'; text: string };

export interface Script {
  name: string;
  content: Content;
}

/** The script as text: a block script's last finished version, or a text script with its errors. */
export function textOf(content: Content): string {
  return content.type === 'text' ? content.text : formatProgram(content.program).text;
}

/**
 * What a match runs, or `null` while the script has errors. Both editors pass on every change at
 * once, so this is always about the script as it is on the screen.
 */
export function programToRun(content: Content): Program | null {
  if (content.type === 'text') return parseScript(content.text).program;
  return content.draft ? null : content.program;
}

export function sameContent(a: Content, b: Content): boolean {
  return a.type === b.type && textOf(a) === textOf(b) && draftOf(a) === draftOf(b);
}

/** Whether the script has a stored draft that this release can't read. */
export const hasLostDraft = (content: Content): boolean =>
  content.type === 'blocks' && content.lostDraft !== undefined;

/** A draft always has its keys in the same order, so its JSON tells two apart. */
function draftOf(content: Content): string | undefined {
  return content.type === 'blocks' ? JSON.stringify(content.draft ?? content.lostDraft) : undefined;
}

export interface ScriptFile {
  text: string;
  /** The size of a block script whose text is over the limit, so that no parser reads it back. */
  tooManyBytes: number | null;
}

/** What an exported file holds. It parses back to the same AST, unless `tooManyBytes` is set. */
export function scriptFile(content: Content): ScriptFile {
  if (content.type === 'text') return { text: content.text, tooManyBytes: null };
  const { text, bytes } = formatProgram(content.program);
  if (bytes <= MAX_TEXT_BYTES) return { text, tooManyBytes: null };
  // Indentation can be most of a deeply nested script, and the parser doesn't need it.
  const flat = text.replace(/^ +/gm, '');
  if (flat.length <= MAX_TEXT_BYTES) return { text: flat, tooManyBytes: null };
  return { text, tooManyBytes: bytes };
}
