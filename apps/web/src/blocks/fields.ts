import * as Blockly from 'blockly/core';

const COUNT = /^[1-9]\d?$/;

/**
 * How many times a loop repeats: 1 to 99, written as the text editor wants it. Anything else shows
 * as wrong while it's typed. If the player leaves it like that, the count from before the edit comes
 * back.
 */
export class CountField extends Blockly.FieldTextInput {
  private used = false;

  constructor() {
    super('5', null, { spellcheck: false, tooltip: 'A whole number from 1 to 99' });
  }

  protected override doClassValidation_(value?: unknown): string | null {
    const text = typeof value === 'number' ? String(value) : value;
    if (typeof text !== 'string') return null;
    return COUNT.test(text.trim()) ? text.trim() : null;
  }

  /**
   * Blockly doesn't draw a field again if its value stays the same. After “5”, nothing and “5”
   * again, the box would still say that the count is wrong.
   */
  protected override doValueUpdate_(value: string): void {
    super.doValueUpdate_(value);
    if (this.isBeingEdited_) this.forceRerender();
  }

  /** Hides the count of a loop that repeats forever. It's kept for when the player wants it back. */
  setUsed(used: boolean): void {
    this.used = used;
    this.setVisible(this.getSourceBlock()?.isCollapsed() === false);
  }

  /** Text for a collapsed block, which has the words of its hidden fields too. */
  protected override getText_(): string | null {
    return this.used ? super.getText_() : '';
  }

  /** Blockly shows every field of a block when it's expanded, so that can't bring this one back. */
  override setVisible(visible: boolean): void {
    super.setVisible(visible && this.used);
  }
}

/** A button on a block, as in “+ else”. Pressing it can remove it. */
export class ButtonField extends Blockly.Field<string> {
  override EDITABLE = false;
  private readonly label: string;
  private readonly press: () => void;

  constructor(text: string, label: string, press: () => void) {
    super(text, null, { tooltip: label });
    this.label = label;
    this.press = press;
  }

  protected override initView(): void {
    super.initView();
    if (this.fieldGroup_) Blockly.utils.dom.addClass(this.fieldGroup_, 'blockButton');
    this.recomputeAriaContext();
  }

  protected override getDisplayText_(): string {
    return this.getValue() ?? '';
  }

  /** The text and label of the block leave its buttons out. */
  protected override getText_(): string {
    return '';
  }

  override computeAriaLabel(): string {
    return '';
  }

  override recomputeAriaContext(): boolean {
    if (!super.recomputeAriaContext()) return false;
    Blockly.utils.aria.setState(
      this.getFocusableElement(),
      Blockly.utils.aria.State.LABEL,
      this.label,
    );
    return true;
  }

  protected override showEditor_(): void {
    const block = this.getSourceBlock();
    this.press();
    // The keyboard would otherwise be left on a button that is gone.
    if (this.disposed && block instanceof Blockly.BlockSvg) {
      Blockly.getFocusManager().focusNode(block);
    }
  }
}
