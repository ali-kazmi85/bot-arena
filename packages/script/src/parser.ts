import { MAX_LEVELS, MAX_LOOP_COUNT, MAX_NODES } from '@bot-arena/contracts';
import type { Condition, Program, Statement } from '@bot-arena/contracts';
import { closeBlock, neverRuns, openBlock } from './blocks.ts';
import type { Block, Chain, If, Loop, Owner } from './blocks.ts';
import { tooManyLevels, tooManyNodes } from './limits.ts';
import { advice, inOrder, MAX_PROBLEMS, oneOf, quote } from './problems.ts';
import type { Problem } from './problems.ts';
import { Reader } from './reader.ts';
import type { Word } from './reader.ts';
import { suggest } from './suggest.ts';
import { endOf, measureText } from './tokens.ts';
import type { Range, Token } from './tokens.ts';
import { COMMANDS, DIRECTIONS, SENSOR_NAMES, SENSORS } from './words.ts';

/** The PRD's 10 KB, counted in UTF-8. */
export const MAX_TEXT_BYTES = 10 * 1024;

export interface ParseResult {
  /** `null` if there are any errors. Otherwise it's valid under the contract's `programSchema`. */
  program: Program | null;
  /** Where each node of `program` is, by ID. An `if` or `loop` runs to its last “}”. */
  positions: Map<number, Range>;
  /** In the order of the text. One mistake gives one error. */
  errors: Problem[];
  /** In the order of the text. A script with only warnings can run. */
  warnings: Problem[];
  /** What to color, in the order of the text. Text that is too long has them up to the limit. */
  words: Word[];
  /** Nodes that could be read, even if there are errors. `null` if the text is too long to read. */
  nodes: number | null;
  /** The size of the text in UTF-8. */
  bytes: number;
}

const find = <T extends string>(words: readonly T[], text: string | undefined) =>
  words.find((word) => word === text);

const isCount = (text: string) => /^[1-9]\d*$/.test(text) && Number(text) <= MAX_LOOP_COUNT;

function suggestCommand(word: string, canElse: boolean): string | null {
  const plain = word.toLowerCase();
  if (canElse && plain === 'elif') return 'else if';
  if (find(DIRECTIONS, plain)) return `turn ${plain}`;
  const count = /^loop(\d+)$/.exec(plain)?.[1];
  if (count !== undefined) return isCount(count) ? `loop ${count}` : null;
  const elses = canElse ? ['else', 'else if'] : [];
  return suggest(word, [...COMMANDS, 'turn left', 'turn right', ...elses]);
}

/**
 * Reads a script. It keeps its own stack of open blocks instead of calling itself, so nesting
 * can't overflow the call stack. After a mistake it carries on as if the likely fix were there.
 */
class Parser extends Reader {
  private readonly body: Statement[] = [];
  private block: Block = openBlock({ type: 'script' }, this.body, null, false);
  private readonly outer: Block[] = [];
  private readonly positions = new Map<number, Range>();
  private readonly warnings: Problem[] = [];
  private nodes = 0;
  private levels = 0;
  private firstNodeOver: Range | null = null;
  private firstLevelOver: Range | null = null;

  parse(): Omit<ParseResult, 'bytes'> {
    for (let token = this.take(); token; token = this.take()) {
      this.failed = token.guessed;
      if (token.text === '}') this.closeBrace(token);
      else if (token.text === '{') this.strayOpenBrace(token);
      else if (token.text === 'else') this.elsePart(token);
      else this.statement(token);
      if (this.failed) this.skipRest();
    }
    this.checkClosed();

    const mistakes = inOrder([...this.commentErrors, ...this.errors.slice(0, MAX_PROBLEMS)]);
    const errors = [...mistakes.slice(0, MAX_PROBLEMS), ...this.limitErrors()];
    const valid = errors.length === 0;
    return {
      program: valid ? { astVersion: 1, body: this.body } : null,
      positions: valid ? this.positions : new Map<number, Range>(),
      errors: inOrder(errors),
      // With unmatched braces, it isn't clear what comes after what.
      warnings: this.unbalanced ? [] : inOrder(this.warnings).slice(0, MAX_PROBLEMS),
      words: inOrder(this.words),
      nodes: this.nodes,
    };
  }

  // Statements

  private statement(token: Token): void {
    const known = find(COMMANDS, token.text);
    if (known === undefined) {
      this.unknownCommand(token);
      return;
    }
    this.mark(known === 'if' || known === 'loop' ? 'logic' : 'action', token);
    const { block } = this;
    block.chain = null;
    block.afterElse = false;
    if (block.endless && !block.warned && !token.guessed) {
      const { start, end } = token;
      this.warnings.push({ start, end, message: neverRuns(block.endless), suggestion: null });
      block.warned = true;
    }
    if (known === 'if') this.ifStatement(token);
    else if (known === 'loop') this.loopStatement(token);
    else this.action(token);
  }

  /** Numbers a node and records where it is. */
  private node(token: Token, end = token.end): number {
    if (token.guessed) return 0;
    this.nodes += 1;
    if (this.nodes > MAX_NODES) this.firstNodeOver ??= token;
    this.positions.set(this.nodes, { start: token.start, end });
    return this.nodes;
  }

  private action(token: Token): void {
    const id = this.node(token);
    if (token.text !== 'turn') {
      this.block.statements.push({ id, type: token.text === 'move' ? 'move' : 'shoot' });
      return;
    }
    const next = this.peek();
    const direction = find(DIRECTIONS, next?.text);
    if (next && direction) {
      this.index += 1;
      this.mark('action', next);
      this.block.statements.push({ id, type: 'turn', direction });
      this.endNode(id, next);
      return;
    }
    const wrong = this.takeWrongWord();
    if (!wrong) {
      this.failMissing(`“turn” needs ${oneOf(DIRECTIONS)} after it.`);
      return;
    }
    const suggestion = suggest(wrong.text, DIRECTIONS);
    const message = `${quote(wrong.text)} isn’t a direction. ${advice(suggestion, DIRECTIONS)}`;
    this.fail(wrong, message, suggestion);
  }

  private endNode(id: number, last: Token | undefined): void {
    const position = this.positions.get(id);
    if (position && last) position.end = last.end;
  }

  private unknownCommand(token: Token): void {
    const { text } = token;
    const sensor = find(SENSOR_NAMES, text);
    if (sensor) {
      const example = `“if ${sensor} is ${SENSORS[sensor][0]}”`;
      this.fail(token, `“${sensor}” is a sensor, so it needs an “if” before it, as in ${example}.`);
    } else {
      const suggestion = suggestCommand(text, this.block.chain !== null);
      const message = `${quote(text)} isn’t a command. ${advice(suggestion, COMMANDS)}`;
      this.fail(token, message, suggestion);
      if (suggestion !== null) {
        const words = suggestion
          .split(' ')
          .map((word) => ({ ...token, text: word, guessed: true }));
        this.tokens.splice(this.index, 0, ...words);
        this.failed = false; // The guess is read next, and it stays quiet.
        return;
      }
    }
    this.skipRest();
    const brace = this.takeIf('{');
    if (brace) this.openUnknown(token, brace);
  }

  private strayOpenBrace(token: Token): void {
    this.failBraces(() => {
      this.fail(token, 'This “{” needs an “if” or “loop” before it.');
    });
    this.openUnknown(token, token);
  }

  /** Opens a block whose start couldn't be read. It may have been an `if`, so allow an `else`. */
  private openUnknown(token: Token, brace: Token | null): void {
    const node: If = { id: 0, type: 'if', branches: [], else: null };
    const chain: Chain = { node, line: token.start.line, endless: false };
    this.push({ type: 'branch', chain }, [], brace);
  }

  // Blocks

  private loopStatement(token: Token): void {
    this.checkLevel(token);
    const node: Loop = { id: this.node(token), type: 'loop', count: null, body: [] };
    this.block.statements.push(node);
    const next = this.peek();
    let name = 'loop';
    if (next && isCount(next.text)) {
      this.index += 1;
      this.mark('logic', next);
      node.count = Number(next.text);
      name = `loop ${next.text}`;
    } else {
      const wrong = this.takeWrongWord();
      if (wrong) this.wrongCount(wrong);
    }
    const forever = node.count === null && !this.failed;
    this.open({ type: 'loop', node, line: token.start.line, forever }, node.body, name);
  }

  private wrongCount(token: Token): void {
    const shorter = token.text.replace(/^0+/, '');
    const suggestion = shorter !== token.text && isCount(shorter) ? shorter : null;
    const help =
      suggestion === null
        ? `Use a whole number from 1 to ${MAX_LOOP_COUNT}, or no number to repeat forever.`
        : `Did you mean “${suggestion}”?`;
    this.fail(token, `${quote(token.text)} isn’t a loop count. ${help}`, suggestion);
  }

  private ifStatement(token: Token): void {
    this.checkLevel(token);
    const node: If = { id: this.node(token), type: 'if', branches: [], else: null };
    this.block.statements.push(node);
    this.branch({ node, line: token.start.line, endless: true });
  }

  /** Reads from the condition to the “{”. */
  private branch(chain: Chain): void {
    const condition = this.condition();
    const body: Statement[] = [];
    if (condition) chain.node.branches.push({ condition, body });
    const name = condition ? `${condition.sensor} is ${condition.value}` : 'if';
    this.open({ type: 'branch', chain }, body, name);
  }

  private condition(): Condition | null {
    const token = this.peek();
    const sensor = find(SENSOR_NAMES, token?.text);
    if (!token || !sensor) {
      const wrong = this.takeWrongWord();
      if (!wrong) {
        this.failMissing('“if” needs a condition after it, as in “if scan is enemy”.');
        return null;
      }
      const suggestion = suggest(wrong.text, SENSOR_NAMES);
      const message = `${quote(wrong.text)} isn’t a sensor. ${advice(suggestion, SENSOR_NAMES)}`;
      this.fail(wrong, message, suggestion);
      return null;
    }
    this.index += 1;
    this.mark('sensor', token);
    const values: readonly string[] = SENSORS[sensor];

    const is = this.takeIf('is');
    if (!is) {
      const wrong = this.takeWrongWord();
      const rule = `“${sensor}” needs “is” after it, as in “${sensor} is ${SENSORS[sensor][0]}”.`;
      if (!wrong) this.failMissing(rule);
      else if (values.includes(wrong.text)) this.fail(wrong, rule, `is ${wrong.text}`);
      else {
        const isEquals = /^=+$/.test(wrong.text);
        const suggestion = isEquals ? 'is' : suggest(wrong.text, ['is']);
        this.fail(wrong, `${quote(wrong.text)} can’t go here. ${rule}`, suggestion);
      }
      return null;
    }

    this.mark('sensor', is);

    const last = this.peek();
    const scanned = sensor === 'scan' ? find(SENSORS.scan, last?.text) : undefined;
    const direction = sensor === 'radar' ? find(SENSORS.radar, last?.text) : undefined;
    if (last && (scanned ?? direction)) {
      this.index += 1;
      this.mark('sensor', last);
      const id = this.node(token, last.end);
      if (scanned) return { id, sensor: 'scan', value: scanned };
      if (direction) return { id, sensor: 'radar', value: direction };
    }
    const wrong = this.takeWrongWord();
    if (!wrong) {
      this.failMissing(`“${sensor} is” needs ${oneOf(values)} after it.`);
      return null;
    }
    const suggestion = suggest(wrong.text, values);
    const message = `${quote(wrong.text)} isn’t something “${sensor}” can return. ${advice(suggestion, values)}`;
    this.fail(wrong, message, suggestion);
    return null;
  }

  private elsePart(token: Token): void {
    this.mark('logic', token);
    if (!this.block.chain && !this.block.afterElse && this.block.owner.type === 'branch') {
      this.failBraces(() => {
        this.fail(token, '“else” needs a “}” before it, to close the block above.');
      });
      this.close(this.tokens[this.index - 2]);
    }
    const { chain, afterElse } = this.block;
    if (!chain) {
      this.failBraces(() => {
        const message = afterElse
          ? 'An “if” can have only one “else”, and it comes last.'
          : '“else” needs an “if” block just before it.';
        this.fail(token, message);
      });
      if (this.peek()?.text !== 'if') this.openUnknown(token, this.takeIf('{'));
      return;
    }
    this.block.chain = null;
    const second = this.takeIf('if');
    if (second) {
      this.mark('logic', second);
      this.branch(chain);
      return;
    }
    const wrong = this.takeWrongWord();
    if (wrong) {
      const isSensor = find(SENSOR_NAMES, wrong.text) !== undefined;
      const suggestion = isSensor ? `if ${wrong.text}` : suggest(wrong.text, ['if']);
      const help =
        suggestion === null
          ? '“else” needs “{” or “if” after it.'
          : `Did you mean “${suggestion}”?`;
      this.fail(wrong, `${quote(wrong.text)} can’t go here. ${help}`, suggestion);
      this.open({ type: 'branch', chain }, [], 'else');
      return;
    }
    chain.node.else = [];
    this.open({ type: 'else', chain }, chain.node.else, 'else', '“{” or “if”');
  }

  /** Reads the “{” after `name` and starts the block, even if the “{” is missing. */
  private open(owner: Owner, statements: Statement[], name: string, needs = 'a “{”'): void {
    if (this.failed) this.skipRest();
    let brace = this.takeIf('{');
    if (!brace) {
      const wrong = this.takeWrongWord();
      if (wrong) {
        this.fail(wrong, `${quote(wrong.text)} can’t go here. “${name}” needs ${needs} after it.`);
        this.skipRest();
        brace = this.takeIf('{');
      }
    }
    if (!brace) {
      this.failBraces(() => {
        this.failMissing(`“${name}” needs ${needs} after it.`);
      });
    }
    this.push(owner, statements, brace);
  }

  private push(owner: Owner, statements: Statement[], brace: Token | null): void {
    this.outer.push(this.block);
    this.block = openBlock(owner, statements, brace, this.block.warned);
    this.failed = false;
  }

  private closeBrace(token: Token): void {
    if (this.close(token)) return;
    this.failBraces(() => {
      this.fail(token, 'This “}” has no “{” to close.');
    });
  }

  /** Ends the current block at `last`. Returns false if none is open. */
  private close(last: Token | undefined): boolean {
    const parent = this.outer.pop();
    const { owner } = this.block;
    if (!parent || owner.type === 'script') return false;
    this.endNode(owner.type === 'loop' ? owner.node.id : owner.chain.node.id, last);
    closeBlock(this.block, parent);
    this.block = parent;
    return true;
  }

  private checkClosed(): void {
    const { brace } = this.block;
    if (!brace || this.unbalanced) return;
    this.failed = false;
    const others = this.outer.length - 1;
    const message =
      others === 0
        ? 'This “{” is never closed. Add a “}” after its last command.'
        : `This “{” and ${others} more before it are never closed. Each one needs a “}”.`;
    this.fail(brace, message);
    this.unbalanced = true;
  }

  // Limits

  private checkLevel(token: Token): void {
    const level = this.outer.length + 1;
    this.levels = Math.max(this.levels, level);
    if (level > MAX_LEVELS) this.firstLevelOver ??= token;
  }

  private limitErrors(): Problem[] {
    const errors: Problem[] = [];
    const add = ({ start, end }: Range, message: string) =>
      errors.push({ start, end, message, suggestion: null });
    if (this.firstNodeOver) add(this.firstNodeOver, tooManyNodes(this.nodes));
    // A missing “}” makes everything after it look deeper than it is.
    if (this.firstLevelOver && !this.unbalanced) {
      add(this.firstLevelOver, tooManyLevels(this.levels));
    }
    return errors;
  }
}

/**
 * Reads a text script. It never throws and never runs any of the text. The size is checked first,
 * and nothing past the limit is read.
 */
export function parseScript(text: string): ParseResult {
  const { bytes, past } = measureText(text, MAX_TEXT_BYTES);
  if (past === null) return { ...new Parser(text).parse(), bytes };
  const [limit, size] = [MAX_TEXT_BYTES, bytes].map((count) => count.toLocaleString('en-US'));
  const message = `A script can have at most 10 KB of text (${limit} bytes), but this one has ${size} bytes.`;
  const start = endOf(text.slice(0, past));
  return {
    program: null,
    positions: new Map(),
    errors: [{ start, end: start, message, suggestion: null }],
    warnings: [],
    words: new Parser(text.slice(0, past)).parse().words,
    nodes: null,
    bytes,
  };
}
