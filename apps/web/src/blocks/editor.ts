import { formatProgram } from '@bot-arena/script';
import * as Blockly from 'blockly/core';
import { sameContent, type BlockContent } from '../scripts/content.ts';
import { showDraft, showProgram } from './fromProgram.ts';
import { keepClearOf } from './loose.ts';
import { goOnFrom, momentOf, replaceBlocks, stepsOf, type Moment, type Steps } from './history.ts';
import { injectBlocks } from './options.ts';
import { PaletteFlyout } from './palette.ts';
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

/** What the player is dragging. Moving a block with keys is something else: that can't delete it. */
export interface BlocksDrag {
  /** How many blocks. */
  blocks: number;
  /** Whether they're over the palette now, where letting go deletes them. */
  isOver: boolean;
}

interface Listeners {
  /** Called at once, and then after every change. */
  onView: (view: BlocksView) => void;
  /** Called with what to save when the player changed the script, but not for opening it. */
  onChange: (content: BlockContent) => void;
  /** Asks the player a question that Blockly has, such as before deleting many blocks. */
  onConfirm: (question: string, answer: (yes: boolean) => void) => void;
  /** Called when the player picks up blocks, brings them over the palette, or lets go: `null`. */
  onDrag: (drag: BlocksDrag | null) => void;
}

/** What an editor leaves for the next one of the same script, to go on undoing. */
export interface BlocksHistory {
  /** What the script said at the end. With anything else, the steps wouldn't fit. */
  content: BlockContent;
  steps: Steps;
}

const { BlockDrag } = Blockly.Events;

/** Room around the start of an empty place, enough to see all of it. */
const HOLE = 50;
/** Between a block and what the page shows over the workspace, in pixels of the window. */
const CLEAR = 16;

/**
 * To the browser, a finger that drags a block scrolls. If it lifts while moving, the browser would
 * go on scrolling, and use the next tap, such as on “Undo”, only to stop that.
 */
const keepFromScrolling = (event: Event): void => {
  if (event.cancelable) event.preventDefault();
};

/** The block editor in an element of the page, without anything around it. */
export class BlocksEditor {
  private readonly workspace: Blockly.WorkspaceSvg;
  private readonly container: Element;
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
  private drag: BlocksDrag | null = null;
  /** Whether blocks in the player's hand are over the palette. */
  private isOver = false;
  /** What the page shows over the workspace is in here. */
  private readonly side: Element;

  constructor(
    { container, side }: { container: Element; side: Element },
    content: BlockContent,
    listeners: Listeners,
    earlier?: BlocksHistory,
  ) {
    this.container = container;
    this.listeners = listeners;
    this.side = side;
    this.program = content.program;
    this.workspace = injectBlocks(container, {
      move: { wheel: true, drag: true },
      // With Ctrl or Cmd, since the wheel alone scrolls.
      zoom: { wheel: true, pinch: true, minScale: 0.4, maxScale: 2 },
    });
    keepClearOf(side, this.workspace);
    // Blockly calls this for every block that the player or a key goes to.
    const scroll = this.workspace.scrollBoundsIntoView.bind(this.workspace);
    this.workspace.scrollBoundsIntoView = (bounds, padding) => {
      scroll(bounds, padding);
      if (!Blockly.Gesture.inProgress()) this.uncover(bounds);
    };
    const flyout = this.workspace.getFlyout();
    if (flyout instanceof PaletteFlyout) {
      flyout.onOver = (isOver) => {
        this.isOver = isOver;
        // Blockly tells of the start of a drag a moment later.
        if (this.drag) this.tellDrag({ ...this.drag, isOver });
      };
    }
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
      if (event instanceof BlockDrag) {
        // Blockly doesn't always tell when moving a block with keys is over.
        const isDrag = this.workspace.isDragging() && !Blockly.KeyboardMover.mover.isMoving();
        const blocks = event.blocks?.length ?? 0;
        this.tellDrag(event.isStart && isDrag ? { blocks, isOver: this.isOver } : null);
      } else if (event.isUiEvent) return;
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
    container.addEventListener('touchmove', keepFromScrolling, { passive: false });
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

  /** Deletes a block with all that is in it and below it, as one step to undo. */
  remove(blockId: string): void {
    // A count that is being typed is a step of its own.
    Blockly.hideChaff();
    const block = this.workspace.getBlockById(blockId);
    if (!block || this.workspace.isDragging()) return;
    Blockly.Events.setGroup(true);
    block.dispose(false, true);
    Blockly.Events.setGroup(false);
    this.passOn();
  }

  /** Puts the keyboard in the workspace, where Blockly's own keys work, such as those for undo. */
  focus(): void {
    Blockly.getFocusManager().focusTree(this.workspace);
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
      // On a phone, the list of problems is a long way below the blocks.
      this.workspace.getInjectionDiv().scrollIntoView({ block: 'nearest' });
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
    this.container.removeEventListener('touchmove', keepFromScrolling);
    Blockly.dialog.setConfirm();
    this.workspace.dispose();
    return left;
  }

  /** Blockly tells of a change a moment later, which can be too late. */
  readonly passOn = (): void => {
    Blockly.hideChaff();
    this.update();
  };

  private tellDrag(drag: BlocksDrag | null): void {
    this.drag = drag;
    this.listeners.onDrag(drag);
  }

  /** Scrolls a part of the workspace out from under what the page shows over it. */
  private uncover({ top, bottom, left, right }: Blockly.utils.Rect): void {
    const { Coordinate, svgMath } = Blockly.utils;
    const at = (x: number, y: number) =>
      svgMath.wsToScreenCoordinates(this.workspace, new Coordinate(x, y));
    const area = this.workspace.getInjectionDiv().getBoundingClientRect();
    const palette = this.workspace.getMetricsManager().getAbsoluteMetrics().left;
    for (const cover of this.side.children) {
      const [start, end] = [at(left, top), at(right, bottom)];
      const box = cover.getBoundingClientRect();
      if (end.x < box.left || start.x > box.right || end.y < box.top || start.y > box.bottom)
        continue;
      const { scrollX, scrollY } = this.workspace;
      if (end.y - start.y + 2 * CLEAR <= box.top - area.top) {
        this.workspace.scroll(scrollX, scrollY - (end.y + CLEAR - box.top));
        continue;
      }
      // There is no room above it, so go left, as far as the start of the block stays in view.
      const room = start.x - CLEAR - area.left - palette;
      const across = Math.min(end.x + CLEAR - box.left, room);
      if (across > 0) this.workspace.scroll(scrollX - across, scrollY);
    }
  }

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
