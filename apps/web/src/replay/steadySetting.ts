import { z } from 'zod';
import { Setting } from './setting.ts';
import { prefersReducedMotion } from './useReducedMotion.ts';

/**
 * Whether the player wants every turn at the speed they chose, also where nothing happens. Until they
 * say so, that's for those who asked their system for less motion.
 */
export const steadySetting = new Setting(
  'bot-arena:steady-speed',
  z.boolean(),
  prefersReducedMotion,
  () => window.localStorage,
);
