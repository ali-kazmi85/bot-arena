import * as Blockly from 'blockly/core';
import { z } from 'zod';
import { ButtonField } from './fields.ts';
import { showLoose } from './loose.ts';
import { drawTile } from './tile.ts';

/**
 * The parts of an `if` after its first branch. Each `else if` has a number of its own, in the names
 * of its inputs, so that removing one never moves the blocks in the others.
 */
const partsSchema = z.strictObject({
  elseIfs: z
    .array(z.int().min(1))
    .refine((keys) => new Set(keys).size === keys.length)
    .default([]),
  else: z.boolean().default(false),
});
type Parts = z.infer<typeof partsSchema>;

/** The number of the first branch, which is always there. */
const FIRST = 0;
export const ELSE = 'ELSE';
const ELSE_ROW = 'ELSE_ROW';
const BUTTONS = 'BUTTONS';
const ADD_ELSE = 'ADD_ELSE';
export const conditionInput = (key: number) => `IF${key}`;
export const bodyInput = (key: number) => `DO${key}`;

export interface IfBlock extends Blockly.Block {
  parts: Parts;
}

export const isIfBlock = (block: Blockly.Block): block is IfBlock => block.type === 'if';

/** The numbers of a block's branches, in order. */
export const branchKeys = (block: IfBlock) => [FIRST, ...block.parts.elseIfs];

/** What Blockly saves about the shape of an `if`. Without `else if` or `else`, that is nothing. */
export const ifState = (parts: Parts): Parts | null =>
  parts.elseIfs.length > 0 || parts.else ? parts : null;

function addBranch(block: IfBlock, key: number): void {
  const row = block.appendValueInput(conditionInput(key)).setCheck('Condition');
  if (key === FIRST) row.appendField('if');
  else {
    row.appendField('else if').appendField(
      new ButtonField('−', 'Remove this “else if”', () => {
        const elseIfs = block.parts.elseIfs.filter((other) => other !== key);
        change(block, { ...block.parts, elseIfs });
      }),
    );
  }
  block.appendStatementInput(bodyInput(key)).setCheck('Statement');
}

function addElse(block: IfBlock): void {
  block
    .appendDummyInput(ELSE_ROW)
    .appendField('else')
    .appendField(
      new ButtonField('−', 'Remove this “else”', () => {
        change(block, { ...block.parts, else: false });
      }),
    );
  block.appendStatementInput(ELSE).setCheck('Statement');
}

function showAddElse(block: IfBlock): void {
  const press = () => {
    change(block, { ...block.parts, else: true });
  };
  block.getInput(BUTTONS)?.appendField(new ButtonField('+ else', 'Add an “else”', press), ADD_ELSE);
}

/** Adds and removes inputs to match. Blocks in a removed part stay in the workspace, loose. */
function setParts(block: IfBlock, parts: Parts): void {
  const before = block.parts;
  for (const key of before.elseIfs) {
    if (parts.elseIfs.includes(key)) continue;
    block.removeInput(conditionInput(key));
    block.removeInput(bodyInput(key));
  }
  for (const key of parts.elseIfs) if (!before.elseIfs.includes(key)) addBranch(block, key);
  if (before.else && !parts.else) {
    block.removeInput(ELSE_ROW);
    block.removeInput(ELSE);
    showAddElse(block);
  } else if (!before.else && parts.else) {
    addElse(block);
    block.getInput(BUTTONS)?.removeField(ADD_ELSE);
  }
  block.parts = parts;
  const order = parts.elseIfs.flatMap((key) => [conditionInput(key), bodyInput(key)]);
  if (parts.else) order.push(ELSE_ROW, ELSE);
  for (const name of order) block.moveInputBefore(name, BUTTONS);
}

const stateText = (parts: Parts) => {
  const state = ifState(parts);
  return state ? JSON.stringify(state) : '';
};

/** Changes the parts, and moves what comes loose into view, as one step for the player to undo. */
function change(block: IfBlock, parts: Parts): void {
  const group = Blockly.Events.getGroup();
  if (!group) Blockly.Events.setGroup(true);
  try {
    const before = stateText(block.parts);
    const inside = block.getChildren(false).filter((child) => !child.isShadow());
    setParts(block, parts);
    const event = new Blockly.Events.BlockChange(
      block,
      'mutation',
      null,
      before,
      stateText(block.parts),
    );
    Blockly.Events.fire(event);
    const loose = inside.filter((child) => child instanceof Blockly.BlockSvg);
    if (block instanceof Blockly.BlockSvg) {
      showLoose(
        block,
        loose.filter((child) => !child.getParent()),
      );
    }
  } finally {
    Blockly.Events.setGroup(group);
  }
}

export const ifDefinition = {
  init(this: IfBlock) {
    this.parts = { elseIfs: [], else: false };
    this.setPreviousStatement(true, 'Statement');
    this.setNextStatement(true, 'Statement');
    this.setStyle(this.isInFlyout ? 'loop' : 'if');
    if (this.isInFlyout) {
      drawTile(this, 'if, else');
      return;
    }
    addBranch(this, FIRST);
    this.appendDummyInput(BUTTONS).appendField(
      new ButtonField('+ else if', 'Add an “else if”', () => {
        const { elseIfs } = this.parts;
        change(this, { ...this.parts, elseIfs: [...elseIfs, Math.max(FIRST, ...elseIfs) + 1] });
      }),
    );
    showAddElse(this);
    this.setInputsInline(true);
  },
  saveExtraState(this: IfBlock) {
    return ifState(this.parts);
  },
  loadExtraState(this: IfBlock, state: unknown) {
    setParts(this, partsSchema.parse(state));
  },
};
