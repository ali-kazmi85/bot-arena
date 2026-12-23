import type { BotId, EventLog, Trace, TraceStep } from '@bot-arena/contracts';
import { rotate } from './grid.ts';
import type { ScriptNode, ShownScript } from './matchScript.ts';
import { stateAt } from './openReplay.ts';
import { botIn } from './turnView.ts';

type Nodes = ShownScript['nodes'];
type Action = Extract<ScriptNode, { kind: 'action' }>['does'];

/** Whether the script has these steps, and goes from each condition to where its answer leads. */
function hasSteps(nodes: Nodes, steps: readonly TraceStep[]): boolean {
  return steps.every((step, index) => {
    const node = nodes.get(step.node);
    const next = steps[index + 1]?.node;
    if (!node) return false;
    if (node.kind === 'logic') return !('sensor' in step);
    if (node.kind === 'action') return !('sensor' in step) && next === undefined;
    if (!('sensor' in step) || step.sensor !== node.kind) return false;
    const expected = step.result === node.value ? node.yes : node.no;
    return next === undefined || expected === null || next === expected;
  });
}

/** Whether the log agrees that the bot chose this in a turn. `null` is no action. */
function isLogged(log: EventLog, turn: number, bot: BotId, action: Action | null): boolean {
  const { facing } = botIn(stateAt(log, turn - 1), bot);
  for (const event of log.turns[turn - 1]?.events ?? []) {
    if (!('bot' in event) || event.bot !== bot) continue;
    if (event.type === 'shot') return action === 'shoot';
    if (event.type === 'move' || event.type === 'move-failed') return action === 'move';
    if (event.type === 'idle') return action === null;
    if (event.type === 'turn') {
      return action === (event.facing === rotate(facing, 1) ? 'turn right' : 'turn left');
    }
  }
  // The log doesn't say what a destroyed bot had chosen, unless it shot.
  return action !== 'shoot';
}

/**
 * Whether this script can have left this trace in this match. It only compares the three. A bot that
 * is wrongly marked as built-in is noticed here, so it's as strict as it can be without running
 * anything.
 */
export function scriptFits({ nodes }: ShownScript, { bot, turns }: Trace, log: EventLog): boolean {
  return turns.every(({ turn, steps }) => {
    const last = nodes.get(steps.at(-1)?.node ?? 0);
    const action = last?.kind === 'action' ? last.does : null;
    return hasSteps(nodes, steps) && isLogged(log, turn, bot, action);
  });
}
