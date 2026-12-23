import { arena1, type ArenaMap, type EventLog } from '@bot-arena/contracts';

export const MAPS: Record<EventLog['mapId'], ArenaMap> = { 'arena-1': arena1 };
