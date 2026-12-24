import * as Blockly from 'blockly/core';
import { hidden } from './fromProgram.ts';

type State = ReturnType<typeof Blockly.serialization.workspaces.save>;
type Step = Blockly.Events.Abstract;

/** The blocks of a workspace at one moment, with the steps that led there, the oldest first. */
export interface Moment {
  blocks: State;
  done: readonly Step[];
  /** Those that were undone, and can be done again. */
  undone: readonly Step[];
}

/** What an editor leaves for the next one of the same script, to go on undoing. */
export interface Steps {
  /** The blocks when Blockly last told of a change. The steps name them by their ID. */
  blocks: State;
  done: ReturnType<Step['toJson']>[];
  undone: ReturnType<Step['toJson']>[];
  /** The blocks at the end, if they had changed once more by then. */
  last: State | null;
}

export const momentOf = (workspace: Blockly.Workspace): Moment => ({
  blocks: Blockly.serialization.workspaces.save(workspace),
  done: [...workspace.getUndoStack()],
  undone: [...workspace.getRedoStack()],
});

/**
 * `told` is the moment when Blockly last told of a change, which it does a moment later. `now` is
 * the workspace at the end, or `null` if it doesn't count.
 */
export function stepsOf({ blocks, done, undone }: Moment, now: Blockly.Workspace | null): Steps {
  const last = now && Blockly.serialization.workspaces.save(now);
  const isSame = JSON.stringify(last) === JSON.stringify(blocks);
  const write = (steps: readonly Step[]) => steps.map((step) => step.toJson());
  return { blocks, done: write(done), undone: write(undone), last: isSame ? null : last };
}

/** Puts the blocks in an empty workspace, with the same steps to undo. */
export function goOnFrom({ blocks, done, undone }: Steps, workspace: Blockly.Workspace): void {
  hidden(workspace, () => {
    Blockly.serialization.workspaces.load(blocks, workspace);
  });
  workspace.clearUndo();
  const read = (step: object) => Blockly.Events.fromJson(step, workspace);
  workspace.getUndoStack().push(...done.map(read));
  workspace.getRedoStack().push(...undone.map(read));
}

/** Puts other blocks in place of all that are there, as one step to undo. */
export function replaceBlocks(blocks: State, workspace: Blockly.Workspace): void {
  hidden(workspace, () => {
    Blockly.serialization.workspaces.load(blocks, workspace, { recordUndo: true });
  });
}
