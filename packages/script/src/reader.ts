import type { Problem } from './problems.ts';
import { tokenize } from './tokens.ts';
import type { Range, Token } from './tokens.ts';
import { COMMANDS, DIRECTIONS, SENSOR_NAMES, SENSORS } from './words.ts';

/** A part of the text to color. Words that the parser couldn't make sense of aren't among them. */
export interface Word extends Range {
  kind: 'action' | 'sensor' | 'logic' | 'comment';
}

/** What starts something new, so it's never taken as the wrong word in what came before. */
const STARTERS = new Set([...COMMANDS, 'else', '{', '}']);

/** Known words that only ever come later in a statement. */
const CONTINUATIONS = new Set([
  ...DIRECTIONS,
  ...SENSOR_NAMES,
  'is',
  ...SENSORS.scan,
  ...SENSORS.radar,
]);

/** Goes through a script's tokens and collects its errors, at most one for each mistake. */
export class Reader {
  protected readonly tokens: Token[];
  /** One error for each “//” comment. The rest of the script is read as if it were a “#” one. */
  protected readonly commentErrors: Problem[];
  /** What has been understood so far, after the comments. */
  protected readonly words: Word[];
  protected index = 0;
  protected readonly errors: Problem[] = [];
  /** Whether the current statement has had its one error. */
  protected failed = false;
  /** Whether the braces don't match up. Later brace errors would only repeat the first one. */
  protected unbalanced = false;

  constructor(text: string) {
    const { tokens, comments, slashes } = tokenize(text);
    this.tokens = tokens;
    this.words = comments.map((range) => ({ ...range, kind: 'comment' }));
    const message = 'Comments start with “#”, not “//”.';
    this.commentErrors = slashes.map((range) => ({ ...range, message, suggestion: '#' }));
  }

  protected peek(): Token | undefined {
    return this.tokens[this.index];
  }

  protected take(): Token | undefined {
    const token = this.peek();
    if (token) this.index += 1;
    return token;
  }

  protected takeIf(text: string): Token | null {
    return this.peek()?.text === text ? (this.take() ?? null) : null;
  }

  protected mark(kind: Word['kind'], { start, end, guessed }: Token): void {
    if (!guessed) this.words.push({ start, end, kind });
  }

  /** The next token, if it's on the same line and doesn't start something new. */
  protected takeWrongWord(): Token | null {
    const next = this.peek();
    const sameLine = next?.start.line === this.tokens[this.index - 1]?.end.line;
    return next && sameLine && !STARTERS.has(next.text) ? (this.take() ?? null) : null;
  }

  /** Skips what is left of a statement that has an error, and any extra brace inside it. */
  protected skipRest(): void {
    while (this.takeWrongWord() || this.skipExtraBrace());
  }

  /** Skips a brace that has more of the same statement after it, as in “if { scan is wall {”. */
  private skipExtraBrace(): boolean {
    const [last, brace, next] = this.tokens.slice(this.index - 1, this.index + 2);
    if (!last || !brace || !next || !CONTINUATIONS.has(next.text)) return false;
    if (brace.text !== '{' && brace.text !== '}') return false;
    if (last.end.line !== next.start.line) return false;
    this.index += 1;
    return true;
  }

  // Problems

  protected fail({ start, end }: Range, message: string, suggestion: string | null = null): void {
    if (!this.failed) this.errors.push({ start, end, message, suggestion });
    this.failed = true;
  }

  /** Reports something missing, just after the last token. */
  protected failMissing(message: string): void {
    const end = this.tokens[this.index - 1]?.end ?? { line: 1, column: 1 };
    this.fail({ start: end, end }, message);
  }

  /** Runs `report` for the first problem with the braces only. */
  protected failBraces(report: () => void): void {
    if (!this.unbalanced) report();
    this.failed = true;
    this.unbalanced = true;
  }
}
