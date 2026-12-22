/** What the player sees of each built-in bot. An `id` is part of shared links, so don't rename it. */
export const builtInBots = [
  { id: 'charger', name: 'Charger', description: 'Closes the distance and shoots on sight.' },
  {
    id: 'sentry',
    name: 'Sentry',
    description: 'Holds its ground and turns to cover every side.',
  },
  { id: 'hunter', name: 'Hunter', description: 'Uses radar to track the enemy down.' },
] as const;

export type BuiltInBot = (typeof builtInBots)[number];
export type BuiltInBotId = BuiltInBot['id'];

/** The bot with this `id`, which may be anything a link or the browser's history held. */
export function findBuiltInBot(id: unknown): BuiltInBot | undefined {
  return builtInBots.find((bot) => bot.id === id);
}
