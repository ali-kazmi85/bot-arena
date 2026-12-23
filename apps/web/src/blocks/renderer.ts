import * as Blockly from 'blockly/core';

const { ConstantProvider, Renderer, RenderInfo } = Blockly.zelos;

/** The palette's blocks are all this wide, and the script's at least this wide, by their style. */
const PALETTE_WIDTH = 164;
/** How much wider its round ends make a sensor there. */
const ROUND_ENDS = 24;
const MIN_WIDTH: Record<string, number> = { action: 150, loop: 216 };

/** The width of the gap around a block, which `blocks.css` draws. */
const EDGE = 4;

/** Flat blocks with square corners, where Blockly's fit together like a puzzle. */
class FlatConstants extends ConstantProvider {
  constructor() {
    super();
    this.CORNER_RADIUS = 0;
    this.FIELD_BORDER_RECT_RADIUS = 0;
    this.FIELD_BORDER_RECT_Y_PADDING = EDGE;
    this.NOTCH_HEIGHT = 0;
    this.STATEMENT_BOTTOM_SPACER = 0;
    this.MEDIUM_PADDING = 12;
    this.STATEMENT_INPUT_PADDING_LEFT = 20;
    this.EMPTY_STATEMENT_INPUT_HEIGHT = 28;
    this.BOTTOM_ROW_AFTER_STATEMENT_MIN_HEIGHT = 18;
  }

  /** A straight line, as wide as a notch. Blockly still finds where blocks join by it. */
  override makeNotch() {
    const width = this.NOTCH_WIDTH;
    return {
      type: this.SHAPES.NOTCH,
      width,
      height: 0,
      pathLeft: `h ${width}`,
      pathRight: `h ${-width}`,
    };
  }

  /** `blocks.css` has the styles instead. */
  override getCSS_(): string[] {
    return [];
  }
}

type Row = Blockly.blockRendering.Row;

class FlatRenderInfo extends RenderInfo {
  protected override computeBounds_(): void {
    super.computeBounds_();
    if (!(this.block_ instanceof Blockly.BlockSvg)) return;
    const own = MIN_WIDTH[this.block_.getStyleName()] ?? 0;
    const inPalette = PALETTE_WIDTH - (this.block_.outputConnection ? ROUND_ENDS : 0);
    this.width = Math.max(this.width, this.block_.isInFlyout ? inPalette : own);
    this.widthWithChildren = Math.max(this.width, this.widthWithChildren);
  }

  /** Room for the edge of the block in the next row, which would otherwise cover the words. */
  override getSpacerRowHeight_(prev: Row, next: Row): number {
    return Math.max(super.getSpacerRowHeight_(prev, next), EDGE / 2);
  }

  /** Blockly makes some rows less tall here, which only looks right with its notches. */
  protected override finalizeVerticalAlignment_(): void {
    // Every row keeps its height.
  }
}

class FlatRenderer extends Renderer {
  protected override makeConstants_() {
    return new FlatConstants();
  }

  protected override makeRenderInfo_(block: Blockly.BlockSvg) {
    return new FlatRenderInfo(this, block);
  }
}

export const RENDERER = 'flat';
Blockly.blockRendering.register(RENDERER, FlatRenderer);
