import { programSchema, type Program, type TraceStep } from '@bot-arena/contracts';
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

type NodeKind = 'action' | 'logic' | 'scan' | 'radar';

/** A script that ran, ready to be shown with what it did. */
export interface ShownScript {
  /** The player's own, to edit. `null` for a built-in bot's. */
  own: MatchScript | null;
  lines: string[];
  /** Where each node is, by ID. */
  places: ReadonlyMap<number, Range>;
  kinds: ReadonlyMap<number, NodeKind>;
}

const LINE_BREAK = /\r\n?|\n/;

function kindsOf({ body }: Program): Map<number, NodeKind> {
  const kinds = new Map<number, NodeKind>();
  const visit = (statements: Program['body']) => {
    for (const statement of statements) {
      const { id, type } = statement;
      kinds.set(id, type === 'if' || type === 'loop' ? 'logic' : 'action');
      if (type === 'loop') visit(statement.body);
      if (type !== 'if') continue;
      for (const { condition, body: branch } of statement.branches) {
        kinds.set(condition.id, condition.sensor);
        visit(branch);
      }
      visit(statement.else ?? []);
    }
  };
  visit(body);
  return kinds;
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
  return { own, lines, places, kinds: kindsOf(program) };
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
  return { own, lines: text.split(LINE_BREAK), places: positions, kinds: kindsOf(program) };
}

/** Whether a step of a trace is something that this script can do. */
export function canRun({ kinds }: ShownScript, step: TraceStep): boolean {
  const kind = kinds.get(step.node);
  if ('sensor' in step) return kind === step.sensor;
  return kind === 'action' || kind === 'logic';
}
