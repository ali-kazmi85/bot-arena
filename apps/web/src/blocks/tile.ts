import type { Block } from 'blockly/core';

/**
 * In the palette, a block is only its name. Blockly makes a new block from it when it's dragged
 * out, and that one is drawn whole.
 */
export const drawTile = (block: Block, name: string) => block.appendDummyInput().appendField(name);
