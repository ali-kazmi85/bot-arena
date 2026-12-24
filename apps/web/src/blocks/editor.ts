import { formatProgram } from '@bot-arena/script';
import * as Blockly from 'blockly/core';
import { sameContent, type BlockContent } from '../scripts/content.ts';
import { showDraft, showProgram } from './fromProgram.ts';
import { goOnFrom, momentOf, replaceBlocks, stepsOf, type Moment, type Steps } from './history.ts';
import { injectBlocks } from './options.ts';
import { readProgram } from './toProgram.ts';
import type { BlockProblem } from './toProgram.ts';

/** What the page shows about the blocks as they are now. */
export interface BlocksView {
  /** The script as text, with “…” where a condition is missing. Loose blocks aren't in it. */
  text: string;
  nodes: number;
  levels: number;
  problems: BlockProblem[];
  /** Whether there are no blocks at all. */
  isEmpty: boolean;
}

interface Listeners {
  /** Called at once, and then after every change. */
  onView: (view: BlocksView) => void;
  /** Called with what to save when the player changed the script, but not for opening it. */
  onChange: (content: BlockContent) => void;
  /** Asks the player a question that Blockly has, such as before deleting many blocks. */
  onConfirm: (question: string, answer: (yes: boolean) => void) => void;
}

/** What an editor leaves for the next one of the same script, to go on undoing. */
export interface BlocksHistory {
  /** What the script said at the end. With anything else, the steps wouldn't fit. */
  content: BlockContent;
  steps: Steps;
}

const { BLOCK_DRAG } = Blockly.Events;

/** Room around the start of an empty place, enough to see all of it. */
const HOLE = 50;

/** The block editor in an element of the page, without anything around it. */
export class BlocksEditor {
  private readonly workspace: Blockly.WorkspaceSvg;
  private readonly listeners: Listeners;
  private readonly resizes: ResizeObserver;
  /** The last finished version of the script, which is saved beside a draft. */
  private program: BlockContent['program'];
  /** What was last opened or passed on, to tell a change from anything else that happens. */
  private known: string;
  /** The same, as it can be saved. */
  private content: BlockContent;
  /** When Blockly last told of a change. */
  private told: Moment;

  constructor(
    container: Element,
    content: BlockContent,
    listeners: Listeners,
    earlier?: BlocksHistory,
  ) {
    this.listeners = listeners;
    this.program = content.program;
    this.workspace = injectBlocks(container, {
      move: { wheel: true, drag: true },
      // With Ctrl or Cmd, since the wheel alone scrolls.
      zoom: { wheel: true, pinch: true, minScale: 0.4, maxScale: 2 },
    });
    const steps = earlier && sameContent(earlier.content, content) ? earlier.steps : null;
    if (steps) goOnFrom(steps, this.workspace);
    else if (content.draft) showDraft(content.draft, this.workspace);
    else {
      const problem = showProgram(content.program, this.workspace);
      if (problem !== null) throw new Error(problem);
    }
    this.told = momentOf(this.workspace);
    if (steps?.last) replaceBlocks(steps.last, this.workspace);
    this.content = this.read();
    this.known = JSON.stringify(this.content);
    this.workspace.addChangeListener((event) => {
      if (event.isUiEvent && event.type !== (BLOCK_DRAG as string)) return;
      this.update();
      if (!this.workspace.isDragging()) this.told = momentOf(this.workspace);
    });
    Blockly.dialog.setConfirm((question, answer) => {
      listeners.onConfirm(question, (yes) => {
        answer(yes);
        // What had the focus before, a menu, is gone.
        Blockly.getFocusManager().focusTree(this.workspace);
      });
    });
    // Blockly only notices when the window changes size.
    this.resizes = new ResizeObserver(() => {
      Blockly.svgResize(this.workspace);
    });
    this.resizes.observe(container);
    window.addEventListener('pagehide', this.passOn);
  }

  undo(): void {
    // A count that is being typed is a change too.
    Blockly.hideChaff();
    this.workspace.undo(false);
  }

  /** 1 is one step closer, and -1 one step back. */
  zoom(steps: number): void {
    this.workspace.zoomCenter(steps);
  }

  /** Scrolls to the block of a node of the script and selects it, if the script has that node. */
  showNode(node: number): void {
    const blockId = readProgram(this.workspace).blockIds.get(node);
    if (blockId !== undefined) this.show({ blockId, input: null });
  }

  /** Scrolls to the block that a problem is about and selects it. */
  show({ blockId, input }: Pick<BlockProblem, 'blockId' | 'input'>): void {
    const block = this.workspace.getBlockById(blockId);
    if (!block) return;
    // Undo is for the player's own steps.
    Blockly.Events.setRecordUndo(false);
    // A collapsed block doesn't show its own empty place either.
    if (input !== null) block.setCollapsed(false);
    for (let around = block.getSurroundParent(); around; around = around.getSurroundParent()) {
      around.setCollapsed(false);
    }
    Blockly.Events.setRecordUndo(true);
    void Blockly.renderManagement.finishQueuedRenders().then(() => {
      if (block.isDeadOrDying()) return;
      Blockly.getFocusManager().focusNode(block);
      // Blockly scrolls only to a block that the keyboard moves to.
      this.workspace.scrollBoundsIntoView(block.getBoundingRectangleWithoutChildren());
      const hole = input === null ? null : block.getInput(input)?.connection;
      if (!hole) return;
      // An `if` can be taller than the view, with the empty place far below its top.
      const { x, y } = hole;
      this.workspace.scrollBoundsIntoView(
        new Blockly.utils.Rect(y - HOLE, y + HOLE, x - HOLE, x + HOLE),
      );
    });
  }

  /**
   * Removes the editor, and returns what can be undone in the next one. Changes that Blockly hasn't
   * told of yet are still passed on, and are one step to undo.
   */
  close(): BlocksHistory {
    window.removeEventListener('pagehide', this.passOn);
    this.passOn();
    // A block in the player's hand is on its way, so it isn't part of the script.
    const now = this.workspace.isDragging() ? null : this.workspace;
    const left = { content: this.content, steps: stepsOf(this.told, now) };
    this.resizes.disconnect();
    Blockly.dialog.setConfirm();
    this.workspace.dispose();
    return left;
  }

  /** Blockly tells of a change a moment later, which can be too late. */
  readonly passOn = (): void => {
    Blockly.hideChaff();
    this.update();
  };

  private update(): void {
    // The block in the player's hand would count as loose.
    if (this.workspace.isDragging()) return;
    const content = this.read();
    const json = JSON.stringify(content);
    if (json === this.known) return;
    this.known = json;
    this.content = content;
    this.listeners.onChange(content);
  }

  /** Reads the blocks, and tells the page about them. */
  private read(): BlockContent {
    const { workspace } = this;
    const { program, draft, body, nodes, levels, problems } = readProgram(workspace);
    if (program) this.program = program;
    const wrong = new Set(problems.map(({ blockId }) => blockId));
    for (const block of workspace.getAllBlocks(false)) {
      if (wrong.has(block.id)) block.addClass('hasProblem');
      else block.removeClass('hasProblem');
    }
    this.listeners.onView({
      text: formatProgram({ body }).text,
      nodes,
      levels,
      problems,
      isEmpty: workspace.getTopBlocks(false).length === 0,
    });
    return { type: 'blocks', program: this.program, ...(draft && { draft }) };
  }
}
