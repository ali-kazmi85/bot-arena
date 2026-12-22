import type { Statement } from '@bot-arena/contracts';
import type { Token } from './tokens.ts';

export type If = Extract<Statement, { type: 'if' }>;
export type Loop = Extract<Statement, { type: 'loop' }>;

/** Why nothing after a statement can run. */
export interface Endless {
  /** A loop that repeats forever, or an `if` with an `else` whose every branch has such a loop. */
  type: 'loop' | 'if';
  line: number;
  /** Whether that is the statement itself, not something inside it. */
  direct: boolean;
}

/** An `if` with its `else` parts. */
export interface Chain {
  node: If;
  line: number;
  /** Whether every branch so far is endless. */
  endless: boolean;
}

export type Owner =
  | { type: 'script' }
  | { type: 'loop'; node: Loop; line: number; forever: boolean }
  | { type: 'branch' | 'else'; chain: Chain };

/** A block that is still open, or the script itself. */
export interface Block {
  owner: Owner;
  statements: Statement[];
  /** Its “{”, unless that was missing. */
  brace: Token | null;
  /** The `if` that an `else` here would belong to. */
  chain: Chain | null;
  /** Whether the last statement is an `if` that already has its `else`. */
  afterElse: boolean;
  /** Set once a statement in this block never finishes. */
  endless: Endless | null;
  /** Whether a warning already covers the rest of this block. */
  warned: boolean;
}

export const openBlock = (
  owner: Owner,
  statements: Statement[],
  brace: Token | null,
  warned: boolean,
): Block => ({
  owner,
  statements,
  brace,
  chain: null,
  afterElse: false,
  endless: null,
  warned,
});

/** Records in `parent` that `block`, one of its statements' blocks, has ended. */
export function closeBlock({ owner, endless }: Block, parent: Block): void {
  if (owner.type === 'script') return;
  if (owner.type === 'loop') {
    if (owner.forever) parent.endless ??= { type: 'loop', line: owner.line, direct: true };
    else if (endless) parent.endless ??= { ...endless, direct: false };
    return;
  }
  const { chain } = owner;
  chain.endless &&= endless !== null;
  if (owner.type === 'branch') {
    parent.chain = chain;
    return;
  }
  parent.afterElse = true;
  if (chain.endless) parent.endless ??= { type: 'if', line: chain.line, direct: true };
}

export function neverRuns({ type, line, direct }: Endless): string {
  const where = direct ? 'above' : `on line ${line}`;
  return type === 'loop'
    ? `This never runs, because the loop ${where} repeats forever.`
    : `This never runs, because every branch of the “if” ${where} has a loop that repeats forever.`;
}
