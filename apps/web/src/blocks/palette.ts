import * as Blockly from 'blockly/core';

const label = (text: string, name: string) => ({ kind: 'label', text, 'web-class': name });
const gap = (size: number) => ({ kind: 'sep', gap: String(size) });
const tiles = (...types: string[]) => types.map((type) => ({ kind: 'block', type, gap: '8' }));

/** A heading, a line or two about the blocks below it, and the blocks. */
const group = (heading: string, about: string[], types: string[]) => [
  label(heading, 'paletteHeading'),
  gap(8),
  ...about.map((line) => label(line, 'paletteText')).flatMap((line) => [line, gap(0)]),
  gap(8),
  ...tiles(...types),
  gap(28),
];

/** The blocks to build with, as `docs/design/02-block-editor.png` groups them. */
export const palette = {
  kind: 'flyoutToolbox',
  contents: [
    ...group('Actions', ['Each one uses a turn.'], ['move', 'turn', 'shoot']),
    ...group('Sensors', ['Free. Drop them into', 'an if.'], ['scan', 'radar']),
    ...group('Logic', ['Wraps other blocks.'], ['if', 'loop']),
  ],
};

/** The palette's own panel. It keeps its size while the player zooms the script. */
export class PaletteFlyout extends Blockly.VerticalFlyout {
  override readonly CORNER_RADIUS = 0;
  override readonly MARGIN = 24;
  /** Told when a block that would be deleted here comes over the palette, and when it's gone. */
  onOver: ((isOver: boolean) => void) | null = null;

  override getFlyoutScale(): number {
    return 1;
  }

  override onDragEnter(block: Blockly.IDraggable): void {
    super.onDragEnter(block);
    this.onOver?.(true);
  }

  override onDragExit(block: Blockly.IDraggable): void {
    super.onDragExit(block);
    this.onOver?.(false);
  }

  override onDrop(block: Blockly.IDraggable): void {
    super.onDrop(block);
    this.onOver?.(false);
  }
}
