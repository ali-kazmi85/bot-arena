import { z } from 'zod';

export const MAX_NODES = 500;
export const MAX_LEVELS = 10;
export const MAX_LOOP_COUNT = 99;

/** 1 for the first node, then one more for each node in reading order. */
export const nodeIdSchema = z.int().min(1).max(MAX_NODES);

/** What each sensor can return, and so what a condition can compare it with. */
export const scanResultSchema = z.enum(['enemy', 'wall', 'energy', 'empty']);
export type ScanResult = z.infer<typeof scanResultSchema>;
export const radarResultSchema = z.enum(['ahead', 'behind', 'left', 'right']);
export type RadarResult = z.infer<typeof radarResultSchema>;

export const conditionSchema = z.discriminatedUnion('sensor', [
  z.strictObject({ id: nodeIdSchema, sensor: z.literal('scan'), value: scanResultSchema }),
  z.strictObject({ id: nodeIdSchema, sensor: z.literal('radar'), value: radarResultSchema }),
]);
export type Condition = z.infer<typeof conditionSchema>;

const moveSchema = z.strictObject({ id: nodeIdSchema, type: z.literal('move') });
const shootSchema = z.strictObject({ id: nodeIdSchema, type: z.literal('shoot') });
const turnSchema = z.strictObject({
  id: nodeIdSchema,
  type: z.literal('turn'),
  direction: z.enum(['left', 'right']),
});

/** The first branch is the `if`, and each later one is an `else if`. */
const ifSchema = z.strictObject({
  id: nodeIdSchema,
  type: z.literal('if'),
  get branches() {
    return z
      .array(z.strictObject({ condition: conditionSchema, body: z.array(statementSchema) }))
      .min(1);
  },
  /** `null` without an `else`. An `else` with nothing in it is an empty list. */
  get else() {
    return z.array(statementSchema).nullable();
  },
});

const loopSchema = z.strictObject({
  id: nodeIdSchema,
  type: z.literal('loop'),
  /** `null` repeats forever. */
  count: z.int().min(1).max(MAX_LOOP_COUNT).nullable(),
  get body() {
    return z.array(statementSchema);
  },
});

export const statementSchema = z.discriminatedUnion('type', [
  moveSchema,
  shootSchema,
  turnSchema,
  ifSchema,
  loopSchema,
]);
export type Statement = z.infer<typeof statementSchema>;

function property(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null && Object.hasOwn(value, key)
    ? (value as Record<string, unknown>)[key]
    : undefined;
}

/**
 * Counts a script's nodes and its levels of `if` and `loop`. It also takes unchecked input, and
 * it doesn't recurse, so that a script of any depth can be measured before anything walks it.
 */
export function measureProgram(program: unknown): { nodes: number; levels: number } {
  const lists = [{ statements: property(program, 'body'), level: 1 }];
  let nodes = 0;
  let levels = 0;
  for (let list = lists.pop(); list !== undefined; list = lists.pop()) {
    const { statements, level } = list;
    if (!Array.isArray(statements)) continue;
    nodes += statements.length;
    for (const statement of statements as unknown[]) {
      const type = property(statement, 'type');
      if (type !== 'if' && type !== 'loop') continue;
      levels = Math.max(levels, level);
      if (type === 'loop') {
        lists.push({ statements: property(statement, 'body'), level: level + 1 });
        continue;
      }
      lists.push({ statements: property(statement, 'else'), level: level + 1 });
      const branches = property(statement, 'branches');
      if (!Array.isArray(branches)) continue;
      nodes += branches.length; // One condition each.
      for (const branch of branches as unknown[]) {
        lists.push({ statements: property(branch, 'body'), level: level + 1 });
      }
    }
  }
  return { nodes, levels };
}

type Path = (string | number)[];

/** Every node's ID and where it is, in reading order. */
function* idsInOrder(statements: Statement[], path: Path): Generator<{ id: number; path: Path }> {
  for (const [index, statement] of statements.entries()) {
    const here = [...path, index];
    yield { id: statement.id, path: [...here, 'id'] };
    if (statement.type === 'loop') yield* idsInOrder(statement.body, [...here, 'body']);
    if (statement.type !== 'if') continue;
    for (const [branchIndex, { condition, body }] of statement.branches.entries()) {
      const branch = [...here, 'branches', branchIndex];
      yield { id: condition.id, path: [...branch, 'condition', 'id'] };
      yield* idsInOrder(body, [...branch, 'body']);
    }
    if (statement.else) yield* idsInOrder(statement.else, [...here, 'else']);
  }
}

/** A script. The limits are checked first, so oversized input never reaches the recursive part. */
export const programSchema = z
  .unknown()
  .superRefine((program, context) => {
    const { nodes, levels } = measureProgram(program);
    if (nodes > MAX_NODES) {
      const message = `A script can have at most ${MAX_NODES} nodes, but this one has ${nodes}.`;
      context.addIssue({ code: 'custom', path: ['body'], message });
    }
    if (levels > MAX_LEVELS) {
      const message = `A script can be at most ${MAX_LEVELS} levels deep, but this one has ${levels}.`;
      context.addIssue({ code: 'custom', path: ['body'], message });
    }
  })
  .pipe(
    z
      .strictObject({ astVersion: z.literal(1), body: z.array(statementSchema) })
      .superRefine(({ body }, context) => {
        let expected = 1;
        for (const { id, path } of idsInOrder(body, ['body'])) {
          if (id !== expected) {
            const message = `Node IDs must follow reading order: expected ${expected}, not ${id}.`;
            context.addIssue({ code: 'custom', path, message });
            return;
          }
          expected += 1;
        }
      }),
  );
export type Program = z.infer<typeof programSchema>;
