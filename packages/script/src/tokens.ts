/**
 * A place in the text, both counted from 1. Lines end at `\n`, `\r\n` or `\r`. A column counts
 * UTF-16 code units, so a tab is one column and most emoji are two. CodeMirror counts both the
 * same way.
 */
export interface Point {
  line: number;
  column: number;
}

/** `end` is just after the last character. */
export interface Range {
  start: Point;
  end: Point;
}

/** A brace, or a run of anything else between spaces, braces and comments. Never spans lines. */
export interface Token extends Range {
  text: string;
  /** Stands in for a misspelled word that has already been reported. */
  guessed: boolean;
}

/** A line break, a comment to the end of its line, a brace or a word. A “//” ends a word too. */
const PIECES = /\r\n?|\n|(?:#|\/\/)[^\r\n]*|[{}]|(?:(?!\/\/)[^\s{}#])+/g;

/** The words and braces of `text`, its comments, and where a “//” wrongly starts one of them. */
export function tokenize(text: string): { tokens: Token[]; comments: Range[]; slashes: Range[] } {
  const tokens: Token[] = [];
  const comments: Range[] = [];
  const slashes: Range[] = [];
  let line = 1;
  let lineStart = 0;
  for (const { 0: found, index } of text.matchAll(PIECES)) {
    if (found.startsWith('\r') || found === '\n') {
      line += 1;
      lineStart = index + found.length;
      continue;
    }
    const column = index - lineStart + 1;
    const start = { line, column };
    const end = { line, column: column + found.length };
    if (found.startsWith('#') || found.startsWith('//')) {
      comments.push({ start, end });
      if (found.startsWith('/')) slashes.push({ start, end: { line, column: column + 2 } });
      continue;
    }
    tokens.push({ text: found, start, end, guessed: false });
  }
  return { tokens, comments, slashes };
}

/** The size of `text` in UTF-8, and the index of the first character past `limit` bytes, if any. */
export function measureText(text: string, limit: number): { bytes: number; past: number | null } {
  let bytes = 0;
  let past: number | null = null;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.codePointAt(index) ?? 0;
    const start = index;
    if (code > 0xffff) index += 1; // The second half of a surrogate pair.
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
    if (bytes > limit) past ??= start;
  }
  return { bytes, past };
}

/** The place just after the last character of `text`. */
export function endOf(text: string): Point {
  const lines = text.split(/\r\n?|\n/);
  return { line: lines.length, column: (lines.at(-1) ?? '').length + 1 };
}
