import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import {
  MAX_LEVELS,
  MAX_LOOP_COUNT,
  MAX_NODES,
  measureProgram,
  programSchema,
} from '@bot-arena/contracts';
import type { Program } from '@bot-arena/contracts';
import { builtInBots, builtInPrograms, formatProgram, parseScript } from '@bot-arena/script';
import * as Blockly from 'blockly/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  nodesOf,
  pick,
  randomFrom,
  randomProgram,
  times,
} from '../../../../packages/script/test/helpers.ts';
import type { Random } from '../../../../packages/script/test/helpers.ts';
import { makeDraft } from '../scripts/draft.ts';
import { readRecord, writeRecord } from '../scripts/record.ts';
import { readProgram, showDraft, showProgram } from './index.ts';
import { TOKENS } from './options.ts';
import {
  build,
  buttonsOf,
  ifBlock,
  loop,
  loopTimes,
  move,
  press,
  radar,
  scan,
  settle,
  shoot,
  turn,
} from './testBlocks.ts';
import type { Spec } from './testBlocks.ts';

let workspace: Blockly.Workspace;
beforeEach(() => {
  workspace = new Blockly.Workspace();
});

/** Problems as "block: message", with the name of the empty input after the block. */
const problems = () =>
  readProgram(workspace).problems.map(({ blockId, input, message }) => {
    const block = workspace.getBlockById(blockId);
    return `${block?.type ?? 'none'}${input === null ? '' : `.${input}`}: ${message}`;
  });
const program = () => readProgram(workspace).program;
const programOf = (text: string) => parseScript(text).program;
const save = () => Blockly.serialization.workspaces.save(workspace);
const first = (blocks: Blockly.Block[]): Blockly.Block => {
  const [block] = blocks;
  if (!block) throw new Error('There is no block.');
  return block;
};

describe('the built-in bots, built from blocks', () => {
  const enemy = scan('enemy');
  const scripts: Record<string, Spec> = {
    charger: ifBlock(
      [
        [enemy, shoot],
        [scan('wall'), turn('left'), move],
        [radar('ahead'), move],
      ],
      [turn('right')],
    ),
    sentry: ifBlock([[enemy, shoot]], [turn('right')]),
    hunter: ifBlock(
      [
        [enemy, shoot],
        [scan('wall'), turn('right'), move],
        [radar('left'), turn('left')],
        [radar('right'), turn('right')],
        [radar('behind'), turn('right')],
      ],
      [move],
    ),
  };

  it.each(builtInBots)('$name has the AST of its text', ({ id, text }) => {
    const inside = scripts[id];
    build(workspace, inside ? [loop(inside)] : []);
    expect(readProgram(workspace)).toMatchObject({ program: programOf(text), problems: [] });
  });

  it('count nodes and levels as the design does', () => {
    showProgram(builtInPrograms.hunter, workspace);
    expect(readProgram(workspace)).toMatchObject({ nodes: 14, levels: 2 });
  });
});

/** What a node's own block says, in the words of the text. */
function wordsOf(block: Blockly.Block | null): string {
  const value = String(block?.getFieldValue('VALUE'));
  if (block?.outputConnection) return `${block.type} is ${value}`;
  return block?.type === 'turn' ? `turn ${value}` : (block?.type ?? '');
}

describe('AST to blocks and back', () => {
  it('gives the same AST for over 1,000 generated ones, with the block of each node', () => {
    const random = randomFrom(17);
    let checked = 0;
    let largest = 0;
    for (let i = 0; i < 1100; i += 1) {
      const original = randomProgram(random, 5, 5);
      if (measureProgram(original).nodes > MAX_NODES) continue;
      const before = structuredClone(original);
      expect(showProgram(original, workspace)).toBeNull();
      expect(original).toEqual(before);
      const result = readProgram(workspace);
      expect(result.program).toEqual(original);
      const nodes = nodesOf(original.body);
      expect([...result.blockIds.keys()]).toEqual(nodes.map(({ id }) => id));
      expect(new Set(result.blockIds.values()).size).toBe(nodes.length);
      for (const { id, words } of nodes) {
        const block = workspace.getBlockById(result.blockIds.get(id) ?? '');
        const start = words.join(' ');
        const own = wordsOf(block);
        expect(start === own || start.startsWith(`${own} `), `${own} for ${start}`).toBe(true);
      }
      checked += 1;
      largest = Math.max(largest, nodes.length);
    }
    expect(checked).toBeGreaterThan(1000);
    expect(largest).toBeGreaterThan(300);
  });

  it.each([
    '',
    'loop { }',
    'loop 1 { } loop 99 { }',
    'if scan is wall { }',
    'if scan is wall { } else { }',
    'if scan is wall { } else if radar is left { } else { move }',
    'loop { } move',
    'move\n'.repeat(500),
    `${'loop {'.repeat(10)}${'}'.repeat(10)}`,
    `if scan is wall{}${'else if scan is wall{}'.repeat(400)}`,
  ])('keeps the script %#', (text) => {
    const original = programOf(text);
    if (!original) throw new Error('The text has errors.');
    expect(showProgram(original, workspace)).toBeNull();
    expect(program()).toEqual(original);
  });

  it('takes the place of what was there, and can’t be undone', async () => {
    build(workspace, [move]);
    await settle();
    build(workspace, [shoot]);
    showProgram(builtInPrograms.sentry, workspace);
    await settle();
    expect(workspace.getUndoStack()).toEqual([]);
    workspace.undo();
    expect(program()).toEqual(builtInPrograms.sentry);
  });

  const invalid: [string, unknown, string][] = [
    [
      'over 500 nodes',
      { astVersion: 1, body: times(501, (index) => ({ id: index + 1, type: 'move' })) },
      'A script can have at most 500 nodes, but this one has 501.',
    ],
    [
      'from a later version',
      { astVersion: 2, body: [] },
      'This version of the game can’t read it.',
    ],
    [
      'with an unknown command',
      { astVersion: 1, body: [{ id: 1, type: 'jump' }] },
      'This version of the game can’t read it.',
    ],
    ['that is nothing', null, 'This version of the game can’t read it.'],
  ];
  it.each(invalid)('reports a script %s, and changes nothing', (_, script, reason) => {
    build(workspace, [move]);
    const before = save();
    const message = `This script can’t be shown as blocks. ${reason} It hasn’t been changed.`;
    expect(showProgram(script as Program, workspace)).toBe(message);
    expect(save()).toEqual(before);
  });
});

describe('choices', () => {
  // Blockly says in the console which values a dropdown refused.
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    return () => {
      vi.restoreAllMocks();
    };
  });

  it.each([
    ['turn', ['left', 'right']],
    ['scan', ['enemy', 'wall', 'energy', 'empty']],
    ['radar', ['ahead', 'behind', 'left', 'right']],
  ])('%s has a dropdown of its values, and takes no others', (type, values) => {
    const block = workspace.newBlock(type);
    const field = block.getField('VALUE');
    expect(field).toBeInstanceOf(Blockly.FieldDropdown);
    const options = (field as Blockly.FieldDropdown).getOptions();
    expect(options).toEqual(values.map((value) => [value, value]));
    for (const wrong of ['', 'Left', 'north', ' wall', 'é', '__proto__', 0, null, undefined, {}]) {
      block.setFieldValue(wrong, 'VALUE');
      expect(block.getFieldValue('VALUE')).toBe(values[0]);
    }
  });

  it('a new loop repeats forever', () => {
    build(workspace, [{ type: 'loop' }]);
    expect(program()).toEqual(programOf('loop { }'));
  });

  it('a loop count takes every number from 1 to 99', () => {
    const block = first(build(workspace, [loopTimes('5')]));
    for (let count = 1; count <= MAX_LOOP_COUNT; count += 1) {
      block.setFieldValue(String(count), 'COUNT');
      expect(program()).toEqual(programOf(`loop ${count} { }`));
    }
  });

  it.each([
    ...['', ' ', '0', '00', '05', '100', '999', '-1', '+1', '1.5', '1.0', '1,5', '1e1', '0x10'],
    ...['five', 'O', 'NaN', 'Infinity', 'forever', '5 5', '٥', '５', '²', '5️⃣', '5\u200b', '5;'],
    ...[0, 100, 1.5, -1, NaN, Infinity, null, undefined, {}, [7], true],
  ])('a loop count refuses %j and keeps the one it had', (wrong) => {
    const block = first(build(workspace, [loopTimes('42')]));
    block.setFieldValue(wrong, 'COUNT');
    expect(program()).toEqual(programOf('loop 42 { }'));
  });

  it('a loop count can have spaces around it', () => {
    build(workspace, [loopTimes(' 7 ')]);
    expect(program()).toEqual(programOf('loop 7 { }'));
  });

  it('a loop shows its count only while it uses it, and keeps it', () => {
    const block = first(build(workspace, [loopTimes('7')]));
    const count = block.getField('COUNT');
    expect(count?.isVisible()).toBe(true);
    expect(block.toString()).toContain('7');
    block.setFieldValue('forever', 'REPEAT');
    expect(count?.isVisible()).toBe(false);
    expect(block.toString()).not.toContain('7');
    expect(program()).toEqual(programOf('loop { }'));
    count?.setVisible(true); // As Blockly does when a block is expanded.
    expect(count?.isVisible()).toBe(false);
    block.setFieldValue('times', 'REPEAT');
    expect(program()).toEqual(programOf('loop 7 { }'));
  });
});

describe('else if and else', () => {
  const branches: [Spec, Spec][] = [
    [scan('wall'), move],
    [radar('left'), shoot],
    [radar('right'), turn('left')],
  ];
  const three = `if scan is wall { move } else if radar is left { shoot }
    else if radar is right { turn left } else { turn right }`;
  const buildThree = () => first(build(workspace, [ifBlock(branches, [turn('right')])]));

  it('are added in order, with one else, always last', () => {
    const block = buildThree();
    expect(program()).toEqual(programOf(three));
    expect(buttonsOf(block).map((button) => button.getValue())).toEqual([
      '−',
      '−',
      '−',
      '+ else if',
    ]);
    press(block, '+ else if');
    expect(problems()).toEqual([
      'if.IF3: “else if” number 3 needs a condition. Put a “scan” or “radar” block in it.',
    ]);
  });

  it('leave the blocks of a removed part loose, and undo in one step', async () => {
    const block = buildThree();
    await settle();
    press(block, '−', 0);
    await settle();
    expect(problems()).toEqual([
      expect.stringMatching(/^(radar|shoot): .* or delete it\.$/),
      expect.stringMatching(/^(radar|shoot): .* or delete it\.$/),
    ]);
    const others = workspace.getTopBlocks(false).filter((top) => top !== block);
    const removed = others.map((top) => top.id);
    for (const top of others) top.dispose(false);
    const rest = `if scan is wall { move } else if radar is right { turn left } else { turn right }`;
    expect(program()).toEqual(programOf(rest));
    await settle();

    while (removed.some((id) => !workspace.getBlockById(id))) workspace.undo();
    workspace.undo();
    expect(program()).toEqual(programOf(three));
    workspace.undo(true);
    expect(workspace.getTopBlocks(false)).toHaveLength(3);
    workspace.undo();
    expect(program()).toEqual(programOf(three));
  });

  it('take the else away and back', async () => {
    const block = first(build(workspace, [ifBlock([[scan('wall')]], [])]));
    await settle();
    expect(program()).toEqual(programOf('if scan is wall { } else { }'));
    press(block, '−');
    await settle();
    expect(program()).toEqual(programOf('if scan is wall { }'));
    workspace.undo();
    expect(program()).toEqual(programOf('if scan is wall { } else { }'));
    workspace.undo(true);
    expect(program()).toEqual(programOf('if scan is wall { }'));
    press(block, '+ else');
    expect(program()).toEqual(programOf('if scan is wall { } else { }'));
  });

  it.each([
    { elseIfs: [1, 1] },
    { elseIfs: [0] },
    { elseIfs: [1.5] },
    { elseIfs: ['1'] },
    { elseIfs: 3 },
    { else: 'yes' },
    { other: 1 },
    'text',
  ])('refuse the saved shape %j', (extraState) => {
    const load = () => Blockly.serialization.blocks.append({ type: 'if', extraState }, workspace);
    expect(load).toThrow();
  });
});

describe('arrangements', () => {
  const needs = (name: string) => `${name} needs a condition. Put a “scan” or “radar” block in it.`;
  const unjoined = 'isn’t joined to the rest of the script. Join it on, or delete it.';
  const outside = 'isn’t in an “if”. Put it in one, or delete it.';

  it('nothing at all is an empty script', () => {
    expect(readProgram(workspace)).toMatchObject({ program: programOf(''), nodes: 0, levels: 0 });
  });

  it.each<[string, Spec[][], string[]]>([
    ['an empty if', [[ifBlock([[null]])]], [`if.IF0: ${needs('“if”')}`]],
    ['an empty else if', [[ifBlock([[scan('wall')], [null]])]], [`if.IF1: ${needs('“else if”')}`]],
    [
      'empty conditions inside others, in reading order',
      [[loop(ifBlock([[null, ifBlock([[null]])], [scan('wall')], [null, move]]))]],
      [
        `if.IF0: ${needs('“if”')}`,
        `if.IF0: ${needs('“if”')}`,
        `if.IF2: ${needs('“else if” number 2')}`,
      ],
    ],
    ['one loose condition alone', [[radar('left')]], [`radar: “radar is left” ${outside}`]],
    [
      'loose blocks beside a script',
      [[turn('left')], [loop(move, move)], [scan('enemy')], [shoot]],
      [
        `turn: “turn left” ${unjoined}`,
        `scan: “scan is enemy” ${outside}`,
        `shoot: “shoot” ${unjoined}`,
      ],
    ],
    [
      'only the loose block itself, until it is joined',
      [[ifBlock([[null]])], [move, move]],
      [`if: “if” ${unjoined}`],
    ],
  ])('%s', (_, stacks, expected) => {
    for (const [index, stack] of stacks.entries()) first(build(workspace, stack)).moveBy(0, index);
    expect(problems()).toEqual(expected);
    const { program, nodes, blockIds } = readProgram(workspace);
    expect(program).toBeNull();
    // Without the loose ones.
    expect(blockIds.size).toBe(nodes);
  });

  it('the place of a stack doesn’t decide which is the script', () => {
    const big = first(build(workspace, [loop(move)]));
    const small = first(build(workspace, [shoot]));
    for (const y of [-100, 100]) {
      small.moveBy(0, y);
      expect(problems()).toEqual([`shoot: “shoot” ${unjoined}`]);
    }
    big.dispose(false);
    expect(program()).toEqual(programOf('shoot'));
  });

  it('a block that is turned off is reported, wherever it is', () => {
    const spec = loop(ifBlock([[scan('wall'), move]]));
    const block = first(build(workspace, [spec]));
    for (const each of block.getDescendants(false)) {
      each.setDisabledReason(true, 'MANUALLY_DISABLED');
      expect(problems()).toEqual([
        expect.stringMatching(
          /^\w+: “.+” is turned off. Delete it, or put a new one in its place.$/,
        ),
      ]);
      each.setDisabledReason(false, 'MANUALLY_DISABLED');
    }
    expect(problems()).toEqual([]);
  });

  it('a collapsed block still counts', () => {
    showProgram(builtInPrograms.hunter, workspace);
    for (const block of workspace.getAllBlocks(false)) block.setCollapsed(true);
    expect(program()).toEqual(builtInPrograms.hunter);
  });

  it('a palette’s ready-made parts are part of the script', () => {
    Blockly.serialization.blocks.append(
      { type: 'if', inputs: { IF0: { shadow: { type: 'scan', fields: { VALUE: 'wall' } } } } },
      workspace,
    );
    expect(program()).toEqual(programOf('if scan is wall { }'));
  });

  it('the preview of a block being dragged isn’t part of the script', () => {
    const block = first(build(workspace, [loop(move, loop(shoot), turn('left'))]));
    const inner = block.getInputTargetBlock('BODY')?.getNextBlock();
    inner?.setInsertionMarker(true);
    expect(program()).toEqual(programOf('loop { move shoot turn left }'));
    const empty = first(build(new Blockly.Workspace(), [ifBlock([[scan('wall')]])]));
    empty.getInputTargetBlock('IF0')?.setInsertionMarker(true);
    expect(readProgram(empty.workspace).problems).toMatchObject([{ input: 'IF0' }]);
  });

  it('a block of another kind is reported', () => {
    Blockly.common.defineBlocks({
      jump: {
        init(this: Blockly.Block) {
          this.setPreviousStatement(true);
        },
      },
    });
    workspace.newBlock('jump');
    expect(problems()).toEqual(['jump: “jump” isn’t part of a bot’s script. Delete it.']);
    delete Blockly.Blocks['jump'];
  });

  it('a condition doesn’t fit in a stack, nor a command in an if', () => {
    expect(() => build(workspace, [ifBlock([[move]])])).toThrow('doesn’t fit');
    expect(() => build(workspace, [loop(scan('wall'))])).toThrow('doesn’t fit');
  });

  it('an unfinished workspace can be saved and opened as it was', () => {
    build(workspace, [ifBlock([[null, loopTimes('7')], [scan('wall')]], [move])]);
    build(workspace, [radar('left')]);
    const state = save();
    const before = problems();
    workspace = new Blockly.Workspace();
    Blockly.serialization.workspaces.load(state, workspace);
    expect(problems()).toEqual(before);
    expect(save()).toEqual(state);
  });
});

describe('limits', () => {
  const nested = (levels: number, wrap: (inside: Spec[]) => Spec): Spec[] =>
    levels === 0 ? [move] : [wrap(nested(levels - 1, wrap))];

  /** A stack as text, one word or brace a line, each with the ID of its block. */
  function* linesOf(start: Blockly.Block | null): Generator<[text: string, id: string]> {
    for (let block = start; block; block = block.getNextBlock()) {
      const { id, type } = block;
      yield [wordsOf(block), id];
      if (type !== 'if' && type !== 'loop') continue;
      const condition = block.getInputTargetBlock('IF0');
      if (condition) yield [wordsOf(condition), condition.id];
      yield ['{', id];
      yield* linesOf(block.getInputTargetBlock(type === 'if' ? 'DO0' : 'BODY'));
      yield ['}', id];
    }
  }

  /** The one problem has the text editor's own words, on the block that editor points at. */
  function sameAsText(): void {
    const { problems: found, program: none } = readProgram(workspace);
    expect(none).toBeNull();
    const lines = [...linesOf(workspace.getTopBlocks(true)[0] ?? null)];
    const { errors } = parseScript(lines.map(([text]) => text).join('\n'));
    const inText = errors.map(({ message, start }) => ({
      message,
      input: null,
      blockId: lines[start.line - 1]?.[1],
      loose: 0,
    }));
    expect(inText).toHaveLength(1);
    expect(found).toEqual(inText);
  }

  it.each<[string, (nodes: number) => Spec[]]>([
    ['actions', (nodes) => times(nodes, () => move)],
    ['a loop', (nodes) => [loop(...times(nodes - 1, () => move))]],
    ['a condition', (nodes) => [...times(nodes - 2, () => move), ifBlock([[scan('wall')]])]],
  ])('500 nodes are fine and 501 are not, in %s', (_, make) => {
    build(workspace, make(500));
    expect(readProgram(workspace)).toMatchObject({ problems: [], nodes: 500 });
    workspace.clear();
    build(workspace, make(501));
    expect(problems()[0]).toContain('at most 500 nodes, but this one has 501.');
    sameAsText();
    workspace.clear();
    build(workspace, make(520));
    sameAsText();
  });

  it.each<[string, (inside: Spec[]) => Spec]>([
    ['loops', (inside) => loop(...inside)],
    ['ifs', (inside) => ifBlock([[scan('wall'), ...inside]])],
  ])('10 levels are fine and 11 are not, in %s', (_, wrap) => {
    build(workspace, nested(10, wrap));
    expect(readProgram(workspace)).toMatchObject({ problems: [], levels: 10 });
    workspace.clear();
    build(workspace, nested(11, wrap));
    expect(problems()[0]).toContain('at most 10 levels deep, but this one has 11.');
    sameAsText();
    workspace.clear();
    build(workspace, nested(14, wrap));
    sameAsText();
  });

  it('counts the levels in else if and else', () => {
    build(
      workspace,
      nested(10, (inside) => ifBlock([[scan('wall')], [scan('wall'), ...inside]])),
    );
    expect(problems()).toEqual([]);
    workspace.clear();
    build(
      workspace,
      nested(11, (inside) => ifBlock([[scan('wall')]], inside)),
    );
    expect(problems()).toHaveLength(1);
  });

  it('both limits are reported at once, far past them', () => {
    build(workspace, [...nested(300, (inside) => loop(...inside)), ...times(300, () => move)]);
    expect(problems()).toHaveLength(2);
    expect(readProgram(workspace)).toMatchObject({ nodes: 601, levels: 300 });
  });

  it('only 20 other problems are listed, and the limits after them', () => {
    build(
      workspace,
      times(300, () => ifBlock([[null, move]])),
    );
    expect(problems()).toHaveLength(21);
    expect(problems().at(-1)).toContain('at most 500 nodes, but this one has 600.');
  });
});

/** One thing a player can do with a random block, or nothing if it doesn't work on that one. */
const edits: ((random: Random) => void)[] = [
  (random) => {
    const type = pick(random, ['move', 'shoot', 'turn', 'scan', 'radar', 'if', 'if', 'loop']);
    connectSomewhere(random, workspace.newBlock(type));
  },
  (random) => {
    const block = anyBlock(random);
    if (!block) return;
    block.unplug(random(2) === 0);
    if (random(4)) connectSomewhere(random, block);
  },
  (random) => {
    const block = anyBlock(random);
    block?.dispose(random(2) === 0);
  },
  (random) => {
    const buttons = anyBlock(random, 'if');
    const button = buttons && buttonsOf(buttons);
    if (button?.length) pick(random, button).showEditor();
  },
  (random) => {
    const block = anyBlock(random);
    const state = block && Blockly.serialization.blocks.save(block, { addNextBlocks: false });
    if (!state) return;
    connectSomewhere(
      random,
      Blockly.serialization.blocks.append(state, workspace, { recordUndo: true }),
    );
  },
  (random) => {
    const count = pick(random, ['', '0', '1', '99', '100', '1e1', 'x', '٥']);
    const block = anyBlock(random, 'loop');
    block?.setFieldValue(count, 'COUNT');
    block?.setFieldValue(pick(random, ['forever', 'times']), 'REPEAT');
  },
  (random) => {
    const block = anyBlock(random);
    block?.setCollapsed(!block.isCollapsed());
  },
  (random) => {
    const block = random(3) ? null : anyBlock(random);
    block?.setDisabledReason(block.isEnabled(), 'MANUALLY_DISABLED');
  },
  () => {
    workspace.undo();
  },
  () => {
    workspace.undo();
  },
  () => {
    workspace.undo(true);
  },
];

function anyBlock(random: Random, type?: string): Blockly.Block | null {
  const blocks = workspace.getAllBlocks(false).filter((block) => !type || block.type === type);
  return blocks.length > 0 ? pick(random, blocks) : null;
}

function connectSomewhere(random: Random, block: Blockly.Block): void {
  const own = block.outputConnection ?? block.previousConnection;
  const inside = new Set(block.getDescendants(false));
  const open = workspace
    .getAllBlocks(false)
    .filter((other) => !inside.has(other))
    .flatMap((other) => [other.nextConnection, ...other.inputList.map((input) => input.connection)])
    .filter((connection) => connection?.getCheck()?.[0] === own?.getCheck()?.[0]);
  if (own && open.length > 0) own.connect(pick(random, open) as Blockly.Connection);
}

/** The words a stack shows, from the top, with a brace around what is inside each block. */
function shownBy(start: Blockly.Block | null): string {
  let text = '';
  for (let block = start; block; block = block.getNextBlock()) {
    for (const { fieldRow, connection } of block.inputList) {
      const words = fieldRow.map((field) => field.getText()).join(' ');
      // The text has no word for how a loop repeats, only the count.
      text += ` ${words.replace(/(forever|times)$/, '')} `;
      const inside = shownBy(connection?.targetBlock() ?? null);
      if (connection) text += connection.getCheck()?.[0] === 'Statement' ? `{${inside}}` : inside;
    }
    text += '\n';
  }
  return text;
}

/** The levels of `if` and `loop` around a block, with the block itself. */
function levelOf(block: Blockly.Block): number {
  const around = block.getSurroundParent();
  const own = block.type === 'if' || block.type === 'loop' ? 1 : 0;
  return own + (around ? levelOf(around) : 0);
}

/** Works out from Blockly's plain list of blocks whether there is anything to report. */
function shouldBeValid(): boolean {
  const blocks = workspace.getAllBlocks(false);
  const tops = workspace.getTopBlocks(false);
  return (
    tops.length <= 1 &&
    tops.every((top) => !top.outputConnection) &&
    blocks.every((block) => block.isEnabled()) &&
    blocks.every(({ inputList }) =>
      inputList.every(({ name, connection }) => !/^IF/.test(name) || connection?.isConnected()),
    ) &&
    blocks.length <= MAX_NODES &&
    blocks.every((block) => levelOf(block) <= MAX_LEVELS)
  );
}

/** Saved blocks in an order that doesn't depend on which was made last. */
function sorted(state: unknown): string[] {
  const { blocks } = state as { blocks?: { blocks: object[] } };
  return (blocks?.blocks ?? []).map((block) => JSON.stringify(block)).sort();
}

describe('unfinished blocks', () => {
  /** The same as `wordsOf` a stack, for each stack with where it is. */
  const shown = () =>
    workspace.getTopBlocks(true).map((top) => {
      const { x, y } = top.getRelativeToSurfaceXY();
      return { x, y, text: shownBy(top) };
    });

  it('come back as they were, after any edits, by way of storage', async () => {
    const random = randomFrom(18);
    let drafts = 0;
    for (let round = 0; round < 80; round += 1) {
      workspace = new Blockly.Workspace();
      if (round % 2 === 0) showProgram(randomProgram(random, 4, 6), workspace);
      for (let step = 0; step < 12; step += 1) {
        pick(random, edits)(random);
        await settle();
      }
      for (const block of workspace.getAllBlocks(false)) {
        // Neither is part of a draft.
        block.setCollapsed(false);
        block.setDisabledReason(false, 'MANUALLY_DISABLED');
      }
      for (const top of workspace.getTopBlocks(false)) {
        top.moveBy(random(4000) - 2000, random(4000) - 2000);
      }
      const { draft } = readProgram(workspace);
      if (!draft) continue;
      drafts += 1;
      const [before, wrong] = [shown(), problems()];
      const content = { type: 'blocks', program: builtInPrograms.sentry, draft } as const;
      const read = readRecord(writeRecord({ name: 'x', content }));
      expect(read).toEqual({ ok: true, script: { name: 'x', content } });
      workspace = new Blockly.Workspace();
      showDraft(draft, workspace);
      expect(shown()).toEqual(before);
      expect(problems()).toEqual(wrong);
      // Opening isn't a change.
      expect(readProgram(workspace).draft).toEqual(draft);
    }
    expect(drafts).toBeGreaterThan(30);
  });

  it('a loose group says how many blocks go if it’s deleted, and never one of the script', async () => {
    const random = randomFrom(134);
    let deleted = 0;
    for (let round = 0; round < 200; round += 1) {
      workspace = new Blockly.Workspace();
      if (round % 2 === 0) showProgram(randomProgram(random, 4, 6), workspace);
      for (let step = 0; step < 14; step += 1) pick(random, edits)(random);
      await settle();
      const { body } = readProgram(workspace);
      const isLoose = ({ loose }: { loose: number }) => loose > 0;
      for (;;) {
        const { problems: found } = readProgram(workspace);
        const problem = found.find(isLoose);
        if (!problem) break;
        const count = workspace.getAllBlocks(false).length;
        const before = JSON.stringify(save());
        workspace.getBlockById(problem.blockId)?.dispose(false);
        await settle();
        expect(workspace.getAllBlocks(false)).toHaveLength(count - problem.loose);
        expect(readProgram(workspace).body).toEqual(body);
        // One step brings all of it back.
        const after = JSON.stringify(save());
        workspace.undo();
        expect(sorted(save())).toEqual(sorted(JSON.parse(before)));
        workspace.undo(true);
        expect(sorted(save())).toEqual(sorted(JSON.parse(after)));
        deleted += 1;
      }
      expect(workspace.getTopBlocks(false).length).toBeLessThanOrEqual(1);
    }
    expect(deleted).toBeGreaterThan(60);
  });

  it('are the whole draft, with their text even where a condition is missing', () => {
    build(workspace, [loopTimes('3', ifBlock([[null, move], [scan('wall')]], []))]);
    const { program: finished, body, draft } = readProgram(workspace);
    expect(finished).toBeNull();
    expect(formatProgram({ body }).text).toBe(
      'loop 3 {\n  if … {\n    move\n  } else if scan is wall {\n  } else {\n  }\n}',
    );
    const branches = [
      { condition: null, body: [{ type: 'move' as const }] },
      { condition: { sensor: 'scan' as const, value: 'wall' as const }, body: [] },
    ];
    const inside = { type: 'if' as const, branches, else: [] };
    expect(draft).toEqual(
      makeDraft([{ x: 0, y: 0, body: [{ type: 'loop', count: 3, body: [inside] }] }]),
    );
  });

  it('are nothing extra once the script is finished', () => {
    build(workspace, [ifBlock([[scan('wall')]])]);
    expect(readProgram(workspace).draft).toBeNull();
  });
});

describe('any arrangement', () => {
  it('gives a valid AST or a message about a block that is there', async () => {
    const random = randomFrom(1117);
    const seen = { valid: 0, invalid: 0, big: 0 };
    for (let round = 0; round < 40; round += 1) {
      workspace = new Blockly.Workspace();
      if (round % 2 === 0) showProgram(randomProgram(random, 4, 6), workspace);
      for (let step = 0; step < 25; step += 1) {
        pick(random, edits)(random);
        // Undo needs each edit's events to have been passed on.
        await settle();
        const { program: script, problems: found, blockIds, nodes } = readProgram(workspace);
        expect(script !== null).toBe(shouldBeValid());
        expect(script === null).toBe(found.length > 0);
        for (const { blockId, input, message } of found) {
          const block = workspace.getBlockById(blockId);
          expect(block).not.toBeNull();
          if (input !== null) expect(block?.getInputTargetBlock(input)).toBeNull();
          expect(message).not.toMatch(/undefined|null|NaN|\[object/);
        }
        if (!script) {
          seen.invalid += 1;
          continue;
        }
        expect(programSchema.safeParse(script).success).toBe(true);
        expect(script).toEqual(programOf(shownBy(workspace.getTopBlocks(false)[0] ?? null)));
        expect(blockIds.size).toBe(workspace.getAllBlocks(false).length);
        expect(nodes).toBe(blockIds.size);
        expect(programOf(formatProgram(script).text)).toEqual(script);
        seen.valid += 1;
        if (nodes > 10) seen.big += 1;
      }
    }
    expect(seen.valid).toBeGreaterThan(200);
    expect(seen.invalid).toBeGreaterThan(200);
    expect(seen.big).toBeGreaterThan(50);
  });
});

describe('the look', () => {
  it('uses tokens that exist', () => {
    const css = readFileSync(resolve(import.meta.dirname, '../styles/tokens.css'), 'utf8');
    for (const token of Object.values(TOKENS)) expect(css).toContain(`${token}:`);
  });

  it('has Blockly’s license beside the files that were copied from it', () => {
    const blockly = dirname(createRequire(import.meta.url).resolve('blockly'));
    const own = readFileSync(resolve(import.meta.dirname, '../../public/blockly/LICENSE'));
    expect(own.equals(readFileSync(resolve(blockly, 'LICENSE')))).toBe(true);
  });

  it('has Blockly’s own pictures among the game’s files', () => {
    const blockly = dirname(createRequire(import.meta.url).resolve('blockly'));
    for (const name of ['handdelete.cur', 'handclosed.cur', 'sprites.svg']) {
      const own = readFileSync(resolve(import.meta.dirname, '../../public/blockly', name));
      expect(own.equals(readFileSync(resolve(blockly, 'media', name)))).toBe(true);
    }
  });
});
