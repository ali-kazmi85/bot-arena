import { radarResultSchema, scanResultSchema } from '@bot-arena/contracts';
import * as Blockly from 'blockly/core';
import * as english from 'blockly/msg/en';
import { CountField } from './fields.ts';
import { ifDefinition } from './ifBlock.ts';
import { drawTile } from './tile.ts';

/** The names of the fields and inputs. A saved workspace has them, so don't rename them. */
export const VALUE = 'VALUE';
export const REPEAT = 'REPEAT';
export const COUNT = 'COUNT';
export const BODY = 'BODY';
export const FOREVER = 'forever';
export const TIMES = 'times';

const dropdown = (words: readonly string[]) =>
  new Blockly.FieldDropdown(words.map((word): [string, string] => [word, word]));

function makeStatement(block: Blockly.Block): void {
  block.setPreviousStatement(true, 'Statement');
  block.setNextStatement(true, 'Statement');
}

const action = (type: string) => ({
  init(this: Blockly.Block) {
    this.appendDummyInput().appendField(type);
    makeStatement(this);
    this.setStyle('action');
  },
});

const turn = {
  init(this: Blockly.Block) {
    if (this.isInFlyout) drawTile(this, 'turn left or right');
    else {
      const row = this.appendDummyInput().appendField('turn');
      row.appendField(dropdown(['left', 'right']), VALUE);
    }
    makeStatement(this);
    this.setStyle('action');
  },
};

const sensor = (type: string, values: readonly string[]) => ({
  init(this: Blockly.Block) {
    if (this.isInFlyout) drawTile(this, `${type} is …`);
    else this.appendDummyInput().appendField(`${type} is`).appendField(dropdown(values), VALUE);
    this.setOutput(true, 'Condition');
    this.setStyle('sensor');
  },
});

const loop = {
  init(this: Blockly.Block) {
    makeStatement(this);
    this.setStyle('loop');
    if (this.isInFlyout) {
      drawTile(this, 'loop');
      return;
    }
    const count = new CountField();
    const repeat = dropdown([FOREVER, TIMES]);
    repeat.setValidator((value) => {
      count.setUsed(value === TIMES);
      return value;
    });
    this.appendDummyInput()
      .appendField('loop')
      .appendField<string>(count, COUNT)
      .appendField(repeat, REPEAT);
    this.appendStatementInput(BODY).setCheck('Statement');
  },
};

// Blockly's own menus, prompts and screen reader labels. It throws without them.
Blockly.setLocale(english as unknown as Record<string, string>);

// “External Inputs” in a block's menu, which does nothing that a player would see here.
const { registry } = Blockly.ContextMenuRegistry;
if (registry.getItem('blockInline')) registry.unregister('blockInline');

/** One type of block for each word of the language. A saved workspace has the types too. */
Blockly.common.defineBlocks({
  move: action('move'),
  shoot: action('shoot'),
  turn,
  scan: sensor('scan', scanResultSchema.options),
  radar: sensor('radar', radarResultSchema.options),
  if: ifDefinition,
  loop,
});
