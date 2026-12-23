// Blockly is most of this folder's size, so load it with `import()`, on the pages that show blocks.
import './definitions.ts';

export { showProgram } from './fromProgram.ts';
export { blocklyOptions } from './options.ts';
export { readProgram } from './toProgram.ts';
export type { BlockProblem, BlocksResult } from './toProgram.ts';
