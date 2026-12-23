// A page with only the blocks on it, for `blocks.spec.ts`. The game itself never includes it.
import * as Blockly from 'blockly/core';
import { injectBlocks, readProgram, showProgram } from '../../src/blocks/index.ts';
import '../../src/styles/fonts.css';
import '../../src/styles/tokens.css';

const place = document.createElement('div');
place.style.cssText = 'position: fixed; inset: 0';
document.body.append(place);

const workspace = injectBlocks(place);
const page = { Blockly, workspace, injectBlocks, readProgram, showProgram };
Object.assign(window, { page });
export type BlocksPage = typeof page;
