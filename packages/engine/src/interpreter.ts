import { MAX_INSTRUCTIONS } from '@bot-arena/contracts';
import type { IdleReason, Program, Statement, TraceStep } from '@bot-arena/contracts';
import { radar, scan } from './sensors.ts';
import type { View } from './sensors.ts';

type If = Extract<Statement, { type: 'if' }>;
type Loop = Extract<Statement, { type: 'loop' }>;

/** The next instruction. `after` is where the script continues once its block or loop is done. */
type Instruction = Readonly<
  | { next: 'statement'; statement: Statement; block: Statement[]; index: number; after: Position }
  | { next: 'condition'; branch: If['branches'][number]; of: If; index: number; after: Position }
  | { next: 'iteration'; loop: Loop; left: number | null; after: Position }
>;

/**
 * Where a script is, or `null` at its end. A position is never changed, only replaced, so bots
 * that share a script don't affect each other.
 */
export type Position = Instruction | null;

/** What a bot does with its turn. It names no node, because the event log is public. */
export type Choice =
  | { type: 'move' }
  | { type: 'shoot' }
  | { type: 'turn'; direction: 'left' | 'right' }
  | { type: 'idle'; reason: IdleReason };

export interface ScriptTurn {
  choice: Choice;
  /** The instructions that ran, for the bot's private trace. */
  steps: TraceStep[];
  /** Where the next turn continues. */
  position: Position;
}

// These three skip what is free: leaving a block, finishing a loop and taking an `else`. `after`
// was made by them too, so it is always an instruction or the end, however deep the nesting.

function statementAt(block: Statement[], index: number, after: Position): Position {
  const statement = block[index];
  return statement ? { next: 'statement', statement, block, index, after } : after;
}

function conditionAt(of: If, index: number, after: Position): Position {
  const branch = of.branches[index];
  return branch
    ? { next: 'condition', branch, of, index, after }
    : statementAt(of.else ?? [], 0, after);
}

function iterationAt(loop: Loop, left: number | null, after: Position): Position {
  return left === 0 ? after : { next: 'iteration', loop, left, after };
}

export const startOf = ({ body }: Program): Position => statementAt(body, 0, null);

/** Runs a script from `start` until it chooses an action, ends or uses up its instructions. */
export function runScript(start: Position, view: View): ScriptTurn {
  // The state doesn't change while scripts run, so one reading of each sensor lasts the turn.
  const readings = { scan: scan(view), radar: { result: radar(view) } };
  const steps: TraceStep[] = [];
  let position = start;

  while (position && steps.length < MAX_INSTRUCTIONS) {
    const { after } = position;

    if (position.next === 'iteration') {
      const { loop, left } = position;
      steps.push({ node: loop.id });
      position = statementAt(
        loop.body,
        0,
        iterationAt(loop, left === null ? null : left - 1, after),
      );
      continue;
    }

    if (position.next === 'condition') {
      const { branch, of, index } = position;
      const { id: node, sensor, value } = branch.condition;
      steps.push(
        sensor === 'scan'
          ? { node, sensor, ...readings.scan }
          : { node, sensor, ...readings.radar },
      );
      const matches = readings[sensor].result === value;
      position = matches ? statementAt(branch.body, 0, after) : conditionAt(of, index + 1, after);
      continue;
    }

    const { statement, block, index } = position;
    const following = statementAt(block, index + 1, after);
    steps.push({ node: statement.id });
    if (statement.type === 'if') {
      position = conditionAt(statement, 0, following);
    } else if (statement.type === 'loop') {
      position = iterationAt(statement, statement.count, following);
    } else {
      const choice: Choice =
        statement.type === 'turn'
          ? { type: 'turn', direction: statement.direction }
          : { type: statement.type };
      return { choice, steps, position: following };
    }
  }

  // At the limit, a script idles for that reason even if it has nothing left to run.
  const reason = steps.length < MAX_INSTRUCTIONS ? 'script-ended' : 'instruction-limit';
  return { choice: { type: 'idle', reason }, steps, position };
}
