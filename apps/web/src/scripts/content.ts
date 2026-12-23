import type { Program } from '@bot-arena/contracts';
import { formatProgram, MAX_TEXT_BYTES } from '@bot-arena/script';

/** A block script is kept as its AST, and a text script as exactly what the player typed. */
export type Content = { type: 'blocks'; program: Program } | { type: 'text'; text: string };

export interface Script {
  name: string;
  content: Content;
}

/** The script as text. A text script's own text can have errors in it. */
export function textOf(content: Content): string {
  return content.type === 'text' ? content.text : formatProgram(content.program).text;
}

export function sameContent(a: Content, b: Content): boolean {
  return a.type === b.type && textOf(a) === textOf(b);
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
