import * as Blockly from 'blockly/core';
import { expect, it } from 'vitest';
import { goOnFrom, momentOf, replaceBlocks, stepsOf } from './history.ts';
import {
  build,
  ifBlock,
  loop,
  move,
  press,
  radar,
  scan,
  settle,
  shoot,
  turn,
} from './testBlocks.ts';

const stateOf = (workspace: Blockly.Workspace) =>
  JSON.stringify(Blockly.serialization.workspaces.save(workspace));

/** Undoes or redoes everything, and lists what the workspace was after each step. */
async function walk(workspace: Blockly.Workspace, redo: boolean): Promise<string[]> {
  const states: string[] = [];
  const stack = redo ? workspace.getRedoStack() : workspace.getUndoStack();
  while (stack.length > 0) {
    workspace.undo(redo);
    await settle();
    states.push(stateOf(workspace));
  }
  return states;
}

/** As it's kept between two editors. */
function move1to2(from: Blockly.Workspace): Blockly.Workspace {
  const steps = structuredClone(stepsOf(momentOf(from), from));
  const to = new Blockly.Workspace();
  goOnFrom(steps, to);
  return to;
}

const randomFrom = (seed: number) => {
  let state = seed;
  return (below: number) => {
    state = (state * 48_271) % 2_147_483_647;
    return state % below;
  };
};
/** One change of any kind that a player can make. */
function edit(workspace: Blockly.Workspace, next: (below: number) => number): void {
  const blocks = workspace.getAllBlocks(true);
  const block = blocks[next(Math.max(blocks.length, 1))];
  Blockly.Events.setGroup(true);
  switch (next(6)) {
    case 0:
      if (block?.type === 'if')
        press(block, next(2) || block.getInput('ELSE') ? '+ else if' : '+ else');
      break;
    case 1:
      if (block?.type === 'if' && block.getInput('IF1')) press(block, '−');
      break;
    case 2:
      block?.dispose(next(2) === 0);
      break;
    case 3:
      if (block?.type === 'scan') block.setFieldValue(next(2) ? 'wall' : 'energy', 'VALUE');
      break;
    case 4:
      block?.unplug(true);
      break;
    default:
      build(workspace, [
        [move, shoot, turn('left'), loop(move), ifBlock([[scan('enemy'), shoot]], [move])][
          next(5)
        ] ?? move,
      ]);
  }
  Blockly.Events.setGroup(false);
}

it.each(Array.from({ length: 40 }, (_, index) => index + 1))(
  'every step can be undone and done again in the next editor, after any changes (%i)',
  async (seed) => {
    const next = randomFrom(seed);
    const first = new Blockly.Workspace();
    build(first, [
      loop(
        ifBlock(
          [
            [radar('left'), turn('left')],
            [scan('wall'), shoot],
          ],
          [move],
        ),
      ),
    ]);
    await settle();
    first.clearUndo();
    for (let count = 0; count < 8; count += 1) {
      edit(first, next);
      await settle();
    }
    for (let count = next(4); count > 0; count -= 1) {
      first.undo(false);
      await settle();
    }
    const second = move1to2(first);
    expect(stateOf(second)).toBe(stateOf(first));
    const back = await walk(first, false);
    expect(await walk(second, false)).toEqual(back);
    // Halfway there, once more in another one.
    const third = move1to2(second);
    const forth = await walk(first, true);
    expect(await walk(third, true)).toEqual(forth);
    expect(forth.length).toBeGreaterThanOrEqual(back.length);
    for (const workspace of [first, second, third]) workspace.dispose();
  },
);

it('a change that Blockly hasn’t told of yet is one step to undo', async () => {
  const first = new Blockly.Workspace();
  const [block] = build(first, [move, shoot]);
  await settle();
  first.clearUndo();
  const told = momentOf(first);
  const before = stateOf(first);
  block?.dispose(true);
  const steps = structuredClone(stepsOf(told, first));
  const after = stateOf(first);
  await settle();
  expect(steps.last).not.toBeNull();

  const second = new Blockly.Workspace();
  goOnFrom(steps, second);
  if (steps.last) replaceBlocks(steps.last, second);
  await settle();
  expect(stateOf(second)).toBe(after);
  second.undo(false);
  await settle();
  expect(stateOf(second)).toBe(before);
  // What was in the player's hand doesn't count.
  expect(stepsOf(told, null).last).toBeNull();
  for (const workspace of [first, second]) workspace.dispose();
});
