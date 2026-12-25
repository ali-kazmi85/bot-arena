import { arena1 } from '@bot-arena/contracts';
import type {
  BotId,
  Cell,
  Facing,
  MatchEvent,
  MatchState,
  Program,
  Statement,
} from '@bot-arena/contracts';
import type { MatchOutput } from '../src/index.ts';

// Checks a finished match against RULES.md without the engine's own code: every state is worked
// out again from the one before it and the turn's events, and every event has to be justified.

type Bot = MatchState['bots'][number];

const clockwise: Facing[] = ['north', 'east', 'south', 'west'];
const key = ({ x, y }: Cell) => `${x},${y}`;
const walls = new Set(arena1.walls.map(key));
const blocked = (cell: Cell) =>
  cell.x < 0 || cell.x > 11 || cell.y < 0 || cell.y > 11 || walls.has(key(cell));

function ahead({ x, y, facing }: Cell & { facing: Facing }): Cell {
  if (facing === 'north') return { x, y: y - 1 };
  if (facing === 'south') return { x, y: y + 1 };
  return { x: facing === 'east' ? x + 1 : x - 1, y };
}

/** A state as text, to compare two of them. */
export const picture = ({ bots, pickups }: MatchState) =>
  [
    ...bots.map((bot) => `${bot.id} ${key(bot)} ${bot.facing} ${bot.health}`),
    ...pickups.map(key),
  ].join(' | ');

/** The state that `events` lead to, using nothing else. Health is counted, not copied. */
export function follow(before: MatchState, events: MatchEvent[]): MatchState {
  const [a, b] = before.bots;
  const state: MatchState = { bots: [{ ...a }, { ...b }], pickups: before.pickups };
  for (const event of events) {
    if (!('bot' in event)) continue;
    const bot = state.bots[event.bot === 'A' ? 0 : 1];
    if (event.type === 'hit') bot.health -= 1;
    if (event.type === 'turn') bot.facing = event.facing;
    if (event.type === 'move') Object.assign(bot, { x: event.x, y: event.y });
    if (event.type === 'pickup') {
      bot.health = Math.min(3, bot.health + 1);
      state.pickups = state.pickups.filter((pickup) => key(pickup) !== key(event));
    }
  }
  return state;
}

/** Every action in a script, by its node. */
export function actionsIn({ body }: Program): Map<number, string> {
  const actions = new Map<number, string>();
  const visit = (statements: Statement[]) => {
    for (const statement of statements) {
      if (statement.type === 'loop') visit(statement.body);
      else if (statement.type === 'if') {
        for (const branch of statement.branches) visit(branch.body);
        visit(statement.else ?? []);
      } else {
        actions.set(
          statement.id,
          statement.type === 'turn' ? `turn ${statement.direction}` : statement.type,
        );
      }
    }
  };
  visit(body);
  return actions;
}

/** The events a turn should have, given what each bot did. Written from the rules as a list. */
function expectedEvents(
  before: MatchState,
  did: [string, string],
  last: boolean,
  /** What each bot took on earlier turns, or `null` if energy doesn't break ties. */
  energy: [number, number] | null,
): string[] {
  const events: string[] = [];
  const pair = [
    [0, 1],
    [1, 0],
  ] as const;
  const health = before.bots.map((bot) => bot.health) as [number, number];

  const ends = did.map((action, own) => {
    if (action !== 'shoot') return null;
    const enemy = before.bots[own === 0 ? 1 : 0];
    let at: Bot = { ...(before.bots[own] as Bot) };
    for (let range = 5; range > 0 && !blocked(ahead(at)); range -= 1) {
      at = { ...at, ...ahead(at) };
      if (key(at) === key(enemy)) break;
    }
    return key(at);
  });
  for (const [own] of pair) {
    if (ends[own]) events.push(`shot ${before.bots[own].id} ${ends[own]}`);
  }
  for (const [own, other] of pair) {
    if (ends[other] !== key(before.bots[own])) continue;
    health[own] -= 1;
    events.push(`hit ${before.bots[own].id} ${health[own]}`);
  }

  const alive = (own: 0 | 1) => health[own] > 0;
  for (const [own] of pair) {
    if (!alive(own) || !did[own].startsWith('turn')) continue;
    const { id, facing } = before.bots[own];
    const quarters = did[own] === 'turn right' ? 1 : 3;
    events.push(`turn ${id} ${clockwise[(clockwise.indexOf(facing) + quarters) % 4]}`);
  }

  const goals = pair.map(([own]) =>
    alive(own) && did[own] === 'move' ? ahead(before.bots[own]) : null,
  );
  const pickups = new Set(before.pickups.map(key));
  const taken: string[] = [];
  for (const [own, other] of pair) {
    const goal = goals[own];
    if (!goal) continue;
    const { id } = before.bots[own];
    const theirs = goals[other];
    const otherCell = key(before.bots[other]);
    if (blocked(goal)) events.push(`move-failed ${id} wall`);
    else if (theirs && key(theirs) === key(goal)) events.push(`move-failed ${id} same-cell`);
    else if (key(goal) === otherCell && theirs && key(theirs) === key(before.bots[own]))
      events.push(`move-failed ${id} swap`);
    else if (key(goal) === otherCell && (!theirs || blocked(theirs)))
      events.push(`move-failed ${id} occupied`);
    else {
      events.push(`move ${id} ${key(goal)}`);
      if (pickups.has(key(goal))) {
        health[own] = Math.min(3, health[own] + 1);
        taken.push(`pickup ${id} ${key(goal)} ${health[own]}`);
      }
    }
  }
  events.push(...taken);

  for (const [own] of pair) {
    if (alive(own) && did[own].startsWith('idle')) {
      events.push(did[own].replace('idle', `idle ${before.bots[own].id}`));
    }
  }
  const [a, b] = health;
  if (a === 0 || b === 0 || last) {
    const best = (one: number, two: number) => (one > two ? 'A' : one < two ? 'B' : 'nobody');
    const now = (id: BotId) => taken.filter((event) => event.startsWith(`pickup ${id}`)).length;
    const most = energy ? best(energy[0] + now('A'), energy[1] + now('B')) : 'nobody';
    const byEnergy = a === b && most !== 'nobody';
    const reason = a === 0 || b === 0 ? 'destroyed' : 'turn-limit';
    events.push(
      `match-end ${byEnergy ? most : best(a, b)} ${byEnergy ? `${reason}-energy` : reason}`,
    );
  }
  return events;
}

/** An event as text, in the same form as `expectedEvents`. */
function brief(event: MatchEvent): string {
  switch (event.type) {
    case 'shot':
    case 'move':
      return `${event.type} ${event.bot} ${key(event)}`;
    case 'hit':
      return `hit ${event.bot} ${event.health}`;
    case 'turn':
      return `turn ${event.bot} ${event.facing}`;
    case 'pickup':
      return `pickup ${event.bot} ${key(event)} ${event.health}`;
    case 'move-failed':
    case 'idle':
      return `${event.type} ${event.bot} ${event.reason}`;
    case 'match-end':
      return `match-end ${event.winner ?? 'nobody'} ${event.reason}`;
  }
}

/** What a match does against the rules, as a list of problems, and how often each thing happened. */
export function checkMatch({ log, traces }: MatchOutput, scripts: Record<BotId, Program>) {
  const problems: string[] = [];
  const seen: string[] = [];
  const actions = { A: actionsIn(scripts.A), B: actionsIn(scripts.B) };
  let before = log.initialState;
  const energy: [number, number] = [0, 0];

  for (const { turn, events, state } of log.turns) {
    const compare = (what: string, actual: string, expected: string) => {
      if (actual !== expected) problems.push(`turn ${turn}, ${what}: ${actual} not ${expected}`);
    };
    const did = (id: BotId) => {
      const steps = traces[id].turns[turn - 1]?.steps ?? [];
      const reason = steps.length === 100 ? 'instruction-limit' : 'script-ended';
      return actions[id].get(steps.at(-1)?.node ?? 0) ?? `idle ${reason}`;
    };
    const breaker = log.logVersion === 1 ? null : energy;
    const expected = expectedEvents(before, [did('A'), did('B')], turn === 200, breaker);
    compare('events', events.map(brief).join('; '), expected.join('; '));
    compare('state', picture(state), picture(follow(before, events)));

    for (const event of events) {
      seen.push('reason' in event ? `${event.type} ${event.reason}` : event.type);
      if (event.type === 'pickup') {
        const { health } = before.bots[event.bot === 'A' ? 0 : 1];
        seen.push(health === 3 ? 'pickup at full health' : 'pickup that heals');
        energy[event.bot === 'A' ? 0 : 1] += 1;
      }
      if (event.type === 'move') {
        const other = before.bots[event.bot === 'A' ? 1 : 0];
        if (key(event) === key(other)) seen.push('move into a cell the other bot leaves');
      }
    }
    before = state;
  }

  const { winner, reason, turns } = log.result;
  const end = log.turns.at(-1)?.events.at(-1);
  if (end?.type !== 'match-end' || end.winner !== winner || end.reason !== reason) {
    problems.push('the result is not the one in the last event');
  }
  if (turns !== log.turns.length) problems.push('the result has the wrong number of turns');
  seen.push(`${reason}, won by ${winner ?? 'nobody'}`);
  if (winner === null && energy[0] > 0) seen.push(`${reason}, drawn after equal energy`);
  return { problems, seen };
}
