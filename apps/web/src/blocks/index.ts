// Blockly is most of this folder's size, so load it with `import()`, on the pages that show blocks.
import './definitions.ts';

export { BlocksEditor } from './editor.ts';
export type { BlocksDrag, BlocksHistory, BlocksView } from './editor.ts';
export { showDraft, showProgram } from './fromProgram.ts';
export { injectBlocks } from './options.ts';
export { readProgram } from './toProgram.ts';
export type { BlockProblem, BlocksResult } from './toProgram.ts';
