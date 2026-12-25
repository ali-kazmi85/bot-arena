// The address of the rivals, for one of the player's own scripts, which only their browser has.
export const RIVALS_PATH = '/workshop/rivals';

export const rivalsLink = (scriptId: string) =>
  `${RIVALS_PATH}?script=${encodeURIComponent(scriptId)}`;
