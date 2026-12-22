import { radarResultSchema, scanResultSchema } from '@bot-arena/contracts';

/** What can start a statement. */
export const COMMANDS = ['move', 'shoot', 'turn', 'if', 'loop'];
export const DIRECTIONS = ['left', 'right'] as const;
export const SENSOR_NAMES = ['scan', 'radar'] as const;
/** What each sensor can return. */
export const SENSORS = { scan: scanResultSchema.options, radar: radarResultSchema.options };
