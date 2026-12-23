import { MAX_LEVELS, MAX_NODES } from '@bot-arena/contracts';

/** What both editors say about a script that is over a limit. */
export const tooManyNodes = (nodes: number) =>
  `A script can have at most ${MAX_NODES} nodes, but this one has ${nodes}.`;
export const tooManyLevels = (levels: number) =>
  `A script can be at most ${MAX_LEVELS} levels deep, but this one has ${levels}.`;
