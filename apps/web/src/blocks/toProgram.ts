import {
  MAX_LEVELS,
  MAX_NODES,
  programSchema,
  radarResultSchema,
  scanResultSchema,
} from '@bot-arena/contracts';
import type { Program } from '@bot-arena/contracts';
import { MAX_PROBLEMS, tooManyLevels, tooManyNodes } from '@bot-arena/script';
import type { OpenCondition, OpenStatement } from '@bot-arena/script';
import type { Block, Workspace } from 'blockly/core';
import { makeDraft } from '../scripts/draft.ts';
import type { Draft, Piece } from '../scripts/draft.ts';
import { BODY, COUNT, FOREVER, REPEAT, VALUE } from './definitions.ts';
import { bodyInput, branchKeys, conditionInput, ELSE, isIfBlock } from './ifBlock.ts';
import type { IfBlock } from './ifBlock.ts';

/** Something to fix, in words for the player. */
export interface BlockProblem {
  /** The block it's about. */
  blockId: string;
  /** The empty place in that block, for a missing condition. */
  input: string | null;
  message: string;
  /** How many blocks are loose, that one included. 0 if the problem is about the script itself. */
  loose: number;
}

export interface BlocksResult {
  /** `null` if there are any problems. Otherwise it's valid under the contract's `programSchema`. */
  program: Program | null;
  /** The script without loose blocks, even if there are problems. */
  body: OpenStatement[];
  /** Everything in the workspace, to save while there is no program. `null` if there is one. */
  draft: Draft | null;
  /** In the order of the script, then the loose blocks and the limits. */
  problems: BlockProblem[];
  /** The block of each node of `body`, by the node's ID. */
  blockIds: Map<number, string>;
  /** The size of the script without loose blocks, even if there are problems. */
  nodes: number;
  levels: number;
}

/** What a block says, as the player sees it. */
function wordsOf(block: Block): string {
  const value = String(block.getFieldValue(VALUE));
  if (block.type === 'turn') return `“turn ${value}”`;
  return block.outputConnection ? `“${block.type} is ${value}”` : `“${block.type}”`;
}

/** How many blocks are joined to one, itself included. */
const sizeOf = (block: Block) => block.getDescendants(false).length;

/**
 * The blocks of a stack. While a block is dragged, a renderer that isn't Blockly's own can have a
 * preview of it in the workspace, which isn't part of the script.
 */
function* stackFrom(first: Block | null): Generator<Block> {
  for (let block = first; block; block = block.getNextBlock()) {
    if (!block.isInsertionMarker()) yield block;
    // The preview of an `if` or `loop` can be around blocks that are still in the script.
    else
      for (const { connection } of block.inputList)
        yield* stackFrom(connection?.targetBlock() ?? null);
  }
}

class ScriptReader {
  readonly problems: BlockProblem[] = [];
  readonly blockIds = new Map<number, string>();
  nodes = 0;
  levels = 0;
  private firstNodeOver: Block | null = null;
  private firstLevelOver: Block | null = null;

  report(block: Block, message: string, input: string | null = null): void {
    this.problems.push({ blockId: block.id, input, message, loose: 0 });
  }

  /** `piece` is the first of blocks that are joined to each other, but not to the script. */
  reportLoose(piece: Block): void {
    const loose = piece.outputConnection
      ? 'isn’t in an “if”. Put it in one, or delete it.'
      : 'isn’t joined to the rest of the script. Join it on, or delete it.';
    const message = `${wordsOf(piece)} ${loose}`;
    this.problems.push({ blockId: piece.id, input: null, message, loose: sizeOf(piece) });
  }

  reportLimits(): void {
    if (this.firstNodeOver) this.report(this.firstNodeOver, tooManyNodes(this.nodes));
    if (this.firstLevelOver) this.report(this.firstLevelOver, tooManyLevels(this.levels));
  }

  /** Reads a stack whose `if` and `loop` blocks are at `level`. */
  stack(first: Block | null, level: number): OpenStatement[] {
    return [...stackFrom(first)].flatMap((block) => this.statement(block, level) ?? []);
  }

  private node(block: Block): number {
    this.nodes += 1;
    this.blockIds.set(this.nodes, block.id);
    if (this.nodes > MAX_NODES) this.firstNodeOver ??= block;
    if (!block.isEnabled()) {
      this.report(
        block,
        `${wordsOf(block)} is turned off. Delete it, or put a new one in its place.`,
      );
    }
    return this.nodes;
  }

  private statement(block: Block, level: number): OpenStatement | null {
    const id = this.node(block);
    switch (block.type) {
      case 'move':
      case 'shoot':
        return { id, type: block.type };
      case 'turn':
        return {
          id,
          type: 'turn',
          direction: block.getFieldValue(VALUE) === 'left' ? 'left' : 'right',
        };
      case 'loop': {
        this.enter(block, level);
        const forever = block.getFieldValue(REPEAT) === FOREVER;
        const count = forever ? null : Number(block.getFieldValue(COUNT));
        const body = this.stack(block.getInputTargetBlock(BODY), level + 1);
        return { id, type: 'loop', count, body };
      }
    }
    if (isIfBlock(block)) return this.ifStatement(block, id, level);
    this.report(block, `${wordsOf(block)} isn’t part of a bot’s script. Delete it.`);
    return null;
  }

  private enter(block: Block, level: number): void {
    this.levels = Math.max(this.levels, level);
    if (level > MAX_LEVELS) this.firstLevelOver ??= block;
  }

  private ifStatement(block: IfBlock, id: number, level: number): OpenStatement {
    this.enter(block, level);
    const branches = branchKeys(block).map((key, index) => ({
      condition: this.branchCondition(block, key, index),
      body: this.stack(block.getInputTargetBlock(bodyInput(key)), level + 1),
    }));
    const rest = block.parts.else ? this.stack(block.getInputTargetBlock(ELSE), level + 1) : null;
    return { id, type: 'if', branches, else: rest };
  }

  private branchCondition(block: IfBlock, key: number, index: number): OpenCondition | null {
    const input = conditionInput(key);
    const sensor = block.getInputTargetBlock(input);
    if (!sensor || sensor.isInsertionMarker()) {
      const which = block.parts.elseIfs.length > 1 ? `“else if” number ${index}` : '“else if”';
      const name = index === 0 ? '“if”' : which;
      const message = `${name} needs a condition. Put a “scan” or “radar” block in it.`;
      this.report(block, message, input);
      return null;
    }
    return this.condition(sensor);
  }

  condition(sensor: Block): OpenCondition {
    const id = this.node(sensor);
    const value: unknown = sensor.getFieldValue(VALUE);
    return sensor.type === 'scan'
      ? { id, sensor: 'scan', value: scanResultSchema.parse(value) }
      : { id, sensor: 'radar', value: radarResultSchema.parse(value) };
  }
}

/** One group of joined blocks, whether it's the script or loose. */
function readPiece(top: Block): Piece {
  const { x, y } = top.getRelativeToSurfaceXY();
  const place = { x: Math.round(x), y: Math.round(y) };
  const reader = new ScriptReader();
  return top.outputConnection
    ? { ...place, condition: reader.condition(top) }
    : { ...place, body: reader.stack(top, 1) };
}

/**
 * Reads the workspace as a script. The script is the blocks joined in one stack, from the top. If
 * there are several, the biggest is taken as the script and the others are reported as loose, so
 * where they are in the workspace never decides what a bot does. It changes nothing.
 */
export function readProgram(workspace: Workspace): BlocksResult {
  const pieces = workspace.getTopBlocks(true);
  const script = pieces
    .filter(({ outputConnection }) => !outputConnection)
    .reduce<Block | null>((a, b) => (a && sizeOf(a) >= sizeOf(b) ? a : b), null);

  const reader = new ScriptReader();
  const body = reader.stack(script, 1);
  for (const piece of pieces) if (piece !== script) reader.reportLoose(piece);
  reader.problems.splice(MAX_PROBLEMS);
  reader.reportLimits();

  const { problems, blockIds, nodes, levels } = reader;
  const valid = problems.length === 0;
  return {
    program: valid ? programSchema.parse({ astVersion: 1, body }) : null,
    body,
    draft: valid ? null : makeDraft(pieces.map(readPiece)),
    problems,
    blockIds,
    nodes,
    levels,
  };
}
