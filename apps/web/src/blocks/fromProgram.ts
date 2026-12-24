import { programSchema } from '@bot-arena/contracts';
import type { Program } from '@bot-arena/contracts';
import type { OpenCondition, OpenStatement } from '@bot-arena/script';
import * as Blockly from 'blockly/core';
import type { Draft, Piece } from '../scripts/draft.ts';
import { BODY, COUNT, FOREVER, REPEAT, TIMES, VALUE } from './definitions.ts';
import { bodyInput, conditionInput, ELSE, ifState } from './ifBlock.ts';

type State = Blockly.serialization.blocks.State;
type Inputs = NonNullable<State['inputs']>;

const conditionState = ({ sensor, value }: OpenCondition): State => ({
  type: sensor,
  fields: { [VALUE]: value },
});

function statementState(statement: OpenStatement): State {
  const { type } = statement;
  switch (type) {
    case 'move':
    case 'shoot':
      return { type };
    case 'turn':
      return { type, fields: { [VALUE]: statement.direction } };
    case 'loop': {
      const { count, body } = statement;
      const fields =
        count === null ? { [REPEAT]: FOREVER } : { [REPEAT]: TIMES, [COUNT]: String(count) };
      return { type, fields, inputs: stackInput(BODY, body) };
    }
    case 'if': {
      const inputs: Inputs = {};
      for (const [key, { condition, body }] of statement.branches.entries()) {
        if (condition) inputs[conditionInput(key)] = { block: conditionState(condition) };
        Object.assign(inputs, stackInput(bodyInput(key), body));
      }
      Object.assign(inputs, stackInput(ELSE, statement.else ?? []));
      const elseIfs = statement.branches.slice(1).map((_, index) => index + 1);
      const extraState = ifState({ elseIfs, else: statement.else !== null });
      return { type, inputs, ...(extraState && { extraState }) };
    }
  }
}

/** The first block, with the others joined below it. */
const stackState = (statements: OpenStatement[]) =>
  statements.reduceRight<State | null>(
    (next, statement) => ({ ...statementState(statement), ...(next && { next: { block: next } }) }),
    null,
  );

function stackInput(name: string, statements: OpenStatement[]): Inputs {
  const block = stackState(statements);
  return block ? { [name]: { block } } : {};
}

/** Where the script starts, from the workspace's corner. */
const START = { x: 36, y: 28 };

/** Firefox needs over half a minute to add a stack of 500 blocks where it can be seen. */
export function hidden(workspace: Blockly.Workspace, load: () => void): void {
  const style = workspace instanceof Blockly.WorkspaceSvg ? workspace.getCanvas().style : null;
  if (style) style.display = 'none';
  try {
    load();
  } finally {
    if (style) style.display = '';
  }
}

/** Puts pieces in the workspace, in place of everything there. */
function showPieces(pieces: Piece[], workspace: Blockly.Workspace): void {
  const blocks = pieces.flatMap((piece) => {
    const { x, y } = piece;
    const state = 'body' in piece ? stackState(piece.body) : conditionState(piece.condition);
    return state ? [{ ...state, x, y }] : [];
  });
  hidden(workspace, () => {
    Blockly.serialization.workspaces.load({ blocks: { languageVersion: 0, blocks } }, workspace);
  });
  workspace.clearUndo();
}

/** Puts unfinished blocks back where they were. Like `showProgram`, it can't be undone. */
export function showDraft({ pieces }: Draft, workspace: Blockly.Workspace): void {
  showPieces(pieces, workspace);
}

/**
 * Puts a program in the workspace, in place of everything there. It can't be undone, since there's
 * nothing before it to go back to. A program that isn't valid leaves the workspace as it was, and
 * the result says why, in words for the player. Otherwise the result is `null`.
 */
export function showProgram(program: Program, workspace: Blockly.Workspace): string | null {
  const { success, data, error } = programSchema.safeParse(program);
  if (!success) {
    const limit = error.issues.find(({ code }) => code === 'custom');
    const reason = limit?.message ?? 'This version of the game can’t read it.';
    return `This script can’t be shown as blocks. ${reason} It hasn’t been changed.`;
  }
  showPieces([{ ...START, body: data.body }], workspace);
  return null;
}
