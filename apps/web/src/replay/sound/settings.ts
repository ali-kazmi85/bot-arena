import { z } from 'zod';
import { Setting } from '../setting.ts';

export const DEFAULT_VOLUME = 70;

const settingsSchema = z.object({ isOn: z.boolean(), volume: z.int().min(0).max(100) });
export type SoundChoice = z.infer<typeof settingsSchema>;

/** Whether the player wants sound, and how loud. */
export class SoundSettings extends Setting<SoundChoice> {
  constructor(getStorage: () => Pick<Storage, 'getItem' | 'setItem'>) {
    const off = { isOn: false, volume: DEFAULT_VOLUME };
    super('bot-arena:sound', settingsSchema, () => off, getStorage);
  }
}

export const soundSettings = new SoundSettings(() => window.localStorage);
