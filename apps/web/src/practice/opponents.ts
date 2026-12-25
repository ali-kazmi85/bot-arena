import type { Program } from '@bot-arena/contracts';
import { builtInPrograms, rivalPrograms } from '@bot-arena/script';
import { builtInBots, findBuiltInBot, type BuiltInBotId } from '@bot-arena/script/bots';
import { findRival, rivals, type RivalId } from '@bot-arena/script/rivals';
import { z } from 'zod';

/** A bot of the game that a practice match can be against. */
export type OpponentId = BuiltInBotId | RivalId;

export const opponentSchema: z.ZodType<OpponentId> = z.enum([
  ...builtInBots.map(({ id }) => id),
  ...rivals.map(({ id }) => id),
]);

const isRival = (id: OpponentId): id is RivalId => findRival(id) !== undefined;

export const opponentProgram = (id: OpponentId): Program =>
  isRival(id) ? rivalPrograms[id] : builtInPrograms[id];

export const opponentName = (id: OpponentId): string =>
  (findBuiltInBot(id) ?? findRival(id))?.name ?? id;
