// A page with only the blocks on it, for `blocks.spec.ts`. The game itself never includes it.
import * as Blockly from 'blockly/core';
import { blocklyOptions, readProgram, showProgram } from '../../src/blocks/index.ts';
import '../../src/styles/fonts.css';
import '../../src/styles/tokens.css';

const types = ['move', 'turn', 'shoot', 'scan', 'radar', 'if', 'loop'];
const place = document.createElement('div');
place.style.cssText = 'position: fixed; inset: 0';
document.body.append(place);

const workspace = Blockly.inject(place, {
  ...blocklyOptions(),
  collapse: true,
  move: { scrollbars: true },
  toolbox: { kind: 'flyoutToolbox', contents: types.map((type) => ({ kind: 'block', type })) },
});
const page = { Blockly, workspace, readProgram, showProgram };
Object.assign(window, { page });
export type BlocksPage = typeof page;
