import type { Program, Statement } from '@bot-arena/contracts';

/** The same script with its nodes numbered in reading order again. */
function numbered(program: Program): Program {
  let id = 0;
  const visit = (block: Statement[]) => {
    for (const statement of block) {
      statement.id = id += 1;
      if (statement.type === 'loop') visit(statement.body);
      if (statement.type !== 'if') continue;
      for (const { condition, body } of statement.branches) {
        condition.id = id += 1;
        visit(body);
      }
      visit(statement.else ?? []);
    }
  };
  visit(program.body);
  return program;
}

const ACTIONS: Statement[] = [
  { id: 0, type: 'move' },
  { id: 0, type: 'shoot' },
  { id: 0, type: 'turn', direction: 'left' },
  { id: 0, type: 'turn', direction: 'right' },
];
const ADDED: Statement[] = [
  ...ACTIONS,
  { id: 0, type: 'loop', count: null, body: [] },
  { id: 0, type: 'loop', count: 2, body: [] },
  {
    id: 0,
    type: 'if',
    branches: [{ condition: { id: 0, sensor: 'scan', value: 'enemy' }, body: [] }],
    else: null,
  },
];
const CONDITIONS = [
  ...(['enemy', 'wall', 'energy', 'empty'] as const).map((value) => {
    return { id: 0, sensor: 'scan' as const, value };
  }),
  ...(['ahead', 'behind', 'left', 'right'] as const).map((value) => {
    return { id: 0, sensor: 'radar' as const, value };
  }),
];

/** Every script that is one change away: a block removed, added, swapped, replaced or set to another value. */
export function oneEditAway(program: Program): Program[] {
  const edits: ((block: Statement[]) => void)[][] = [];
  const blocksOf = ({ body }: Program): Statement[][] => {
    const visit = (block: Statement[]): Statement[][] => [
      block,
      ...block.flatMap((statement) => {
        if (statement.type === 'loop') return visit(statement.body);
        if (statement.type !== 'if') return [];
        const { branches, else: rest } = statement;
        return [...branches.flatMap((branch) => visit(branch.body)), ...(rest ? visit(rest) : [])];
      }),
    ];
    return visit(body);
  };
  for (const block of blocksOf(program)) {
    const here: (typeof edits)[number] = [];
    /** A change to one statement of the block. */
    const change = <T extends Statement['type']>(
      index: number,
      type: T,
      make: (statement: Extract<Statement, { type: T }>, block: Statement[]) => void,
    ) =>
      here.push((copy) => {
        const statement = copy[index];
        if (statement?.type === type) make(statement as Extract<Statement, { type: T }>, copy);
      });
    for (let index = 0; index <= block.length; index += 1) {
      for (const added of ADDED) here.push((copy) => copy.splice(index, 0, structuredClone(added)));
    }
    for (const [index, statement] of block.entries()) {
      here.push((copy) => copy.splice(index, 1));
      here.push((copy) => copy.splice(index, 2, ...copy.slice(index, index + 2).reverse()));
      for (const action of ACTIONS) {
        here.push((copy) => copy.splice(index, 1, structuredClone(action)));
      }
      for (const count of [null, 1, 2, 9, 99]) {
        here.push((copy) => {
          copy.splice(index, 1, { id: 0, type: 'loop', count, body: copy.slice(index, index + 1) });
        });
        change(index, 'loop', (loop) => (loop.count = count));
      }
      change(index, 'loop', (loop, copy) => copy.splice(index, 1, ...loop.body));
      if (statement.type !== 'if') continue;
      change(index, 'if', (choice) => (choice.else = choice.else ? null : []));
      change(index, 'if', (choice, copy) => {
        // Without the `else`, but with what was in it.
        copy.splice(index + 1, 0, ...(choice.else ?? []));
        choice.else = null;
      });
      for (const at of statement.branches.keys()) {
        change(index, 'if', ({ branches }) => {
          if (branches.length > 1) branches.splice(at, 1);
        });
        change(index, 'if', ({ branches }) => {
          branches.splice(at, 2, ...branches.slice(at, at + 2).reverse());
        });
        for (const condition of CONDITIONS) {
          change(index, 'if', ({ branches }) => {
            const branch = branches[at];
            if (branch) branch.condition = { ...condition };
          });
        }
      }
    }
    edits.push(here);
  }
  const made = edits.flatMap((here, place) =>
    here.map((edit) => {
      const copy = structuredClone(program);
      edit(blocksOf(copy)[place] ?? []);
      return JSON.stringify(numbered(copy));
    }),
  );
  const others = new Set(made);
  others.delete(JSON.stringify(program));
  return [...others].map((text) => JSON.parse(text) as Program);
}
