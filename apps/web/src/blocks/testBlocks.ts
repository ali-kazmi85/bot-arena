import * as Blockly from 'blockly/core';
import { ButtonField } from './fields.ts';
import './definitions.ts';

/** A block to make: what it is, with its field's value, and what goes in its inputs. */
export interface Spec {
  type: string;
  fields?: Record<string, string>;
  /** The names of the buttons to press first. */
  press?: string[];
  inputs?: Record<string, Spec[]>;
}

export const move: Spec = { type: 'move' };
export const shoot: Spec = { type: 'shoot' };
export const turn = (direction: string): Spec => ({ type: 'turn', fields: { VALUE: direction } });
export const scan = (value: string): Spec => ({ type: 'scan', fields: { VALUE: value } });
export const radar = (value: string): Spec => ({ type: 'radar', fields: { VALUE: value } });
export const loop = (...body: Spec[]): Spec => ({ type: 'loop', inputs: { BODY: body } });
export const loopTimes = (count: string, ...body: Spec[]): Spec => ({
  ...loop(...body),
  fields: { REPEAT: 'times', COUNT: count },
});

type Branch = [condition: Spec | null, ...body: Spec[]];

export function ifBlock(branches: Branch[], otherwise?: Spec[]): Spec {
  const inputs: Record<string, Spec[]> = {};
  for (const [index, [condition, ...body]] of branches.entries()) {
    if (condition) inputs[`IF${index}`] = [condition];
    inputs[`DO${index}`] = body;
  }
  if (otherwise) inputs['ELSE'] = otherwise;
  const press = [...branches.slice(1).map(() => '+ else if'), ...(otherwise ? ['+ else'] : [])];
  return { type: 'if', press, inputs };
}

export const buttonsOf = (block: Blockly.Block) =>
  [...block.getFields()].filter((field) => field instanceof ButtonField);

/** Presses one of a block's buttons, the way a click does. */
export function press(block: Blockly.Block, text: string, index = 0): void {
  const button = buttonsOf(block).filter((field) => field.getValue() === text)[index];
  if (!button) throw new Error(`There is no button ${text}.`);
  button.showEditor();
}

function join(connection: Blockly.Connection | null | undefined, block: Blockly.Block): void {
  const own = block.outputConnection ?? block.previousConnection;
  if (!connection || !own?.connect(connection)) throw new Error(`${block.type} doesn’t fit.`);
}

/** Makes blocks one at a time and joins them in a stack, as a player does. */
export function build(workspace: Blockly.Workspace, specs: Spec[]): Blockly.Block[] {
  const blocks = specs.map(({ type, fields = {}, press: names = [], inputs = {} }) => {
    const block = workspace.newBlock(type);
    for (const [name, value] of Object.entries(fields)) block.setFieldValue(value, name);
    for (const name of names) press(block, name);
    for (const [name, inside] of Object.entries(inputs)) {
      const [first] = build(workspace, inside);
      if (first) join(block.getInput(name)?.connection, first);
    }
    return block;
  });
  for (const [index, block] of blocks.slice(1).entries())
    join(blocks[index]?.nextConnection, block);
  return blocks;
}

/** Waits until Blockly has passed on its events, which is when it records them for undo. */
export const settle = () => new Promise((resolve) => setTimeout(resolve));
