import {
  MAX_INSTRUCTIONS,
  type BotId,
  type EventLog,
  type Trace,
  type TraceStep,
} from '@bot-arena/contracts';
import { rotate } from './grid.ts';
import { END, type Next, type ScriptNode, type ShownScript } from './matchScript.ts';
import { stateAt } from './openReplay.ts';
import { botIn } from './turnView.ts';

type Nodes = ShownScript['nodes'];
type Action = Extract<ScriptNode, { kind: 'action' }>['does'];

/**
 * Where the script can continue after a turn with these steps that started at `start`, or `null` if
 * it can't have left them. The order of the steps is in `packages/contracts/RULES.md`.
 */
function after(nodes: Nodes, steps: readonly TraceStep[], start: Next): Next | null {
  let next = start;
  let hasActed = false;
  for (const step of steps) {
    const node = nodes.get(next.find((place) => Math.abs(place) === step.node) ?? END);
    if (!node || hasActed) return null;
    const isCheck = node.kind === 'scan' || node.kind === 'radar';
    if (isCheck !== 'sensor' in step) return null;
    if (isCheck && 'sensor' in step) {
      if (step.sensor !== node.kind) return null;
      next = step.result === node.value ? node.yes : node.no;
    } else if ('next' in node) next = node.next;
    hasActed = node.kind === 'action';
  }
  if (hasActed || steps.length === MAX_INSTRUCTIONS) return next;
  // Only the end of the script stops it sooner.
  return next.includes(END) ? [END] : null;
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
 * Whether this script can have left this trace in this match. It only compares the three, and runs
 * nothing. The turns are one chain, since a turn continues where the one before it stopped. How
 * often a counted loop ran isn't checked. No built-in bot has one, so there each step is the only
 * one possible, and a bot wrongly marked as built-in fits only if it left the same trace.
 */
export function scriptFits({ nodes }: ShownScript, { bot, turns }: Trace, log: EventLog): boolean {
  let next: Next | null = [nodes.has(1) ? 1 : END];
  for (const { turn, steps } of turns) {
    next = after(nodes, steps, next);
    const last = nodes.get(steps.at(-1)?.node ?? END);
    if (!next || !isLogged(log, turn, bot, last?.kind === 'action' ? last.does : null))
      return false;
  }
  return true;
}
