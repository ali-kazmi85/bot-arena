// The built-in bots. This file imports nothing, so a page can list them without loading the parser.

const charger = `loop {
  if scan is enemy {
    shoot
  } else if scan is wall {
    turn left
    move
  } else if radar is ahead {
    move
  } else {
    turn right
  }
}`;

const sentry = `loop {
  if scan is enemy {
    shoot
  } else {
    turn right
  }
}`;

/** The PRD's example script. */
const hunter = `loop {
  if scan is enemy {
    shoot
  } else if scan is wall {
    turn right
    move
  } else if radar is left {
    turn left
  } else if radar is right {
    turn right
  } else if radar is behind {
    turn right
  } else {
    move
  }
}`;

/**
 * Each built-in bot, with what players see of it and its public script. An `id` is part of shared
 * links, so don't rename it. `builtInPrograms` has the scripts as ASTs.
 */
export const builtInBots = [
  {
    id: 'charger',
    name: 'Charger',
    description: 'Closes the distance and shoots on sight.',
    text: charger,
  },
  {
    id: 'sentry',
    name: 'Sentry',
    description: 'Holds its ground and turns to cover every side.',
    text: sentry,
  },
  {
    id: 'hunter',
    name: 'Hunter',
    description: 'Uses radar to track the enemy down.',
    text: hunter,
  },
] as const;

export type BuiltInBot = (typeof builtInBots)[number];
export type BuiltInBotId = BuiltInBot['id'];

/** The bot with this `id`, which may be anything a link or the browser's history held. */
export function findBuiltInBot(id: unknown): BuiltInBot | undefined {
  return builtInBots.find((bot) => bot.id === id);
}
