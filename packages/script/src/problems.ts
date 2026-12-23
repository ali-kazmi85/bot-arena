import type { Point, Range } from './tokens.ts';

/** An error or a warning, with the text to mark. The range is empty where something is missing. */
export interface Problem extends Range {
  message: string;
  /** Text to put in place of the range to fix the problem, if there is a likely fix. */
  suggestion: string | null;
}

/** Only this many errors, and this many warnings, are listed. Limit errors always are. */
export const MAX_PROBLEMS = 20;

const LONGEST_QUOTE = 20;

/** Quotes the player's text, shortened, and with characters nobody can see written as codes. */
export function quote(text: string): string {
  const characters = Array.from(text.slice(0, 2 * LONGEST_QUOTE + 2));
  const shown = characters.slice(0, LONGEST_QUOTE).join('');
  const visible = shown.replace(/\p{C}/gu, (character) => {
    const code = (character.codePointAt(0) ?? 0).toString(16).toUpperCase();
    return `[U+${code.padStart(4, '0')}]`;
  });
  return `“${visible}${characters.length > LONGEST_QUOTE ? '…' : ''}”`;
}

/** Lists choices, as in: “a”, “b” or “c”. */
export function oneOf(choices: readonly string[]): string {
  const quoted = choices.map((choice) => `“${choice}”`);
  return `${quoted.slice(0, -1).join(', ')} or ${quoted.at(-1) ?? ''}`;
}

/** What to say after pointing out a wrong word: the likely fix, or else every choice. */
export const advice = (suggestion: string | null, choices: readonly string[]) =>
  suggestion === null ? `Use ${oneOf(choices)}.` : `Did you mean “${suggestion}”?`;

const compare = (a: Point, b: Point) => a.line - b.line || a.column - b.column;

export const inOrder = <T extends Range>(ranges: T[]): T[] =>
  ranges.toSorted((a, b) => compare(a.start, b.start));
