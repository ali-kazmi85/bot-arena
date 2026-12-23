import { programSchema, type Program } from '@bot-arena/contracts';
import { builtInPrograms, formatProgram, parseScript, type Range } from '@bot-arena/script';
import type { BuiltInBotId } from '@bot-arena/script/bots';
import { z } from 'zod';

/** What a match has to remember of the player's script. */
const matchScriptSchema = z.strictObject({
  /** Finds the script to edit in this browser. It may have been changed or deleted since. */
  id: z.string(),
  /** What ran, as it was. For blocks that is the finished program, without a draft. */
  content: z.discriminatedUnion('type', [
    z.strictObject({ type: z.literal('blocks'), program: programSchema }),
    z.strictObject({ type: z.literal('text'), text: z.string() }),
  ]),
});
export type MatchScript = z.infer<typeof matchScriptSchema>;

export type ScriptNode =
  | { kind: 'logic' }
  | { kind: 'action'; does: 'move' | 'shoot' | 'turn left' | 'turn right' }
  /** With the nodes that come next if it's true and if not, or `null` where that isn't one here. */
  | { kind: 'scan' | 'radar'; value: string; yes: number | null; no: number | null };

/** A script that ran, ready to be shown with what it did. */
export interface ShownScript {
  /** The player's own, to edit. `null` for a built-in bot's. */
  own: MatchScript | null;
  lines: string[];
  /** Where each node is, by ID. */
  places: ReadonlyMap<number, Range>;
  nodes: ReadonlyMap<number, ScriptNode>;
}

const LINE_BREAK = /\r\n?|\n/;

function nodesOf({ body }: Program): Map<number, ScriptNode> {
  const nodes = new Map<number, ScriptNode>();
  const visit = (statements: Program['body']) => {
    for (const statement of statements) {
      const { id, type } = statement;
      if (type === 'loop' || type === 'if') nodes.set(id, { kind: 'logic' });
      else {
        const does = type === 'turn' ? (`turn ${statement.direction}` as const) : type;
        nodes.set(id, { kind: 'action', does });
      }
      if (type === 'loop') visit(statement.body);
      if (type !== 'if') continue;
      const rest = statement.else ?? [];
      for (const [index, { condition, body: branch }] of statement.branches.entries()) {
        const { sensor: kind, value } = condition;
        const no = statement.branches[index + 1]?.condition.id ?? rest[0]?.id ?? null;
        nodes.set(condition.id, { kind, value, yes: branch[0]?.id ?? null, no });
        visit(branch);
      }
      visit(rest);
    }
  };
  visit(body);
  return nodes;
}

/** A program as the game writes it out, where a node is all of its line but the indentation. */
function shownProgram(program: Program, own: MatchScript | null): ShownScript {
  const { text, lines: lineOf } = formatProgram(program);
  const lines = text.split('\n');
  const places = new Map<number, Range>();
  for (const [node, line] of lineOf) {
    const written = lines[line - 1] ?? '';
    const start = { line, column: written.search(/\S/) + 1 };
    places.set(node, { start, end: { line, column: written.length + 1 } });
  }
  return { own, lines, places, nodes: nodesOf(program) };
}

/** Always the bot that the game has, so nobody else's script can be shown as a built-in one. */
export const builtInScript = (bot: BuiltInBotId) => shownProgram(builtInPrograms[bot], null);

/** `null` for anything that no match could have run. */
export function ownScript(value: unknown): ShownScript | null {
  const { data: own } = matchScriptSchema.safeParse(value);
  if (!own) return null;
  if (own.content.type === 'blocks') return shownProgram(own.content.program, own);
  const { text } = own.content;
  const { program, positions } = parseScript(text);
  if (!program) return null;
  return { own, lines: text.split(LINE_BREAK), places: positions, nodes: nodesOf(program) };
}
