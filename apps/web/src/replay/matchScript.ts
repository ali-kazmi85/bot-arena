import { programSchema, type Program } from '@bot-arena/contracts';
import { builtInPrograms, formatProgram, parseScript, type Range } from '@bot-arena/script';
import type { BuiltInBotId } from '@bot-arena/script/bots';
import { z } from 'zod';

/** What a match has to remember of the player's script. */
export const matchScriptSchema = z.strictObject({
  /** Finds the script to edit in this browser. It may have been changed or deleted since. */
  id: z.string(),
  /** What ran, as it was. For blocks that is the finished program, without a draft. */
  content: z.discriminatedUnion('type', [
    z.strictObject({ type: z.literal('blocks'), program: programSchema }),
    z.strictObject({ type: z.literal('text'), text: z.string() }),
  ]),
});
export type MatchScript = z.infer<typeof matchScriptSchema>;

/** The end of a script, as a place where it can continue. */
export const END = 0;
/**
 * Where a script can continue: at a node's ID, or at `END`. The start of a loop's next round is the
 * loop's ID made negative, because it's a step of its own. Only a counted loop leaves a choice.
 */
export type Next = readonly number[];
export type ScriptNode =
  | { kind: 'logic'; next: Next }
  | { kind: 'action'; does: 'move' | 'shoot' | 'turn left' | 'turn right'; next: Next }
  /** `yes` is where it goes if the condition is true. */
  | { kind: 'scan' | 'radar'; value: string; yes: Next; no: Next };

/** A script that ran, ready to be shown with what it did. */
export interface ShownScript {
  /** The player's own, to edit. `null` for a built-in bot's. */
  own: MatchScript | null;
  lines: string[];
  /** Where each node is, by ID. */
  places: ReadonlyMap<number, Range>;
  /** What each node is, by ID, and each loop's rounds by its ID made negative. */
  nodes: ReadonlyMap<number, ScriptNode>;
}

const LINE_BREAK = /\r\n?|\n/;

function nodesOf({ body }: Program): Map<number, ScriptNode> {
  const nodes = new Map<number, ScriptNode>();
  /** Adds a block that is followed by `after`, and returns where it starts. */
  const visit = (block: Program['body'], after: Next): Next => {
    for (const [index, statement] of block.entries()) {
      const { id, type } = statement;
      const following = block[index + 1];
      const next = following ? [following.id] : after;
      if (type === 'loop') {
        const round = [-id];
        const again = statement.count === null ? round : [...round, ...next];
        nodes.set(id, { kind: 'logic', next: round });
        nodes.set(-id, { kind: 'logic', next: visit(statement.body, again) });
      } else if (type === 'if') {
        let no = visit(statement.else ?? [], next);
        for (const { condition, body: branch } of statement.branches.toReversed()) {
          const { id: check, sensor: kind, value } = condition;
          nodes.set(check, { kind, value, yes: visit(branch, next), no });
          no = [check];
        }
        nodes.set(id, { kind: 'logic', next: no });
      } else {
        const does = type === 'turn' ? (`turn ${statement.direction}` as const) : type;
        nodes.set(id, { kind: 'action', does, next });
      }
    }
    return block[0] ? [block[0].id] : after;
  };
  visit(body, [END]);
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
