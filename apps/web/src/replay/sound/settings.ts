import { z } from 'zod';

const KEY = 'bot-arena:sound';
export const DEFAULT_VOLUME = 70;

const settingsSchema = z.object({ isOn: z.boolean(), volume: z.int().min(0).max(100) });
export type SoundChoice = z.infer<typeof settingsSchema>;

/**
 * Whether the player wants sound, and how loud. If the browser can't store it, it lasts until a
 * reload. `getStorage` may throw, as `window.localStorage` does if the player blocks it.
 */
export class SoundSettings {
  readonly #getStorage: () => Pick<Storage, 'getItem' | 'setItem'>;
  #choice: SoundChoice | null = null;

  constructor(getStorage: () => Pick<Storage, 'getItem' | 'setItem'>) {
    this.#getStorage = getStorage;
  }

  get choice(): SoundChoice {
    this.#choice ??= this.#read() ?? { isOn: false, volume: DEFAULT_VOLUME };
    return this.#choice;
  }

  save(choice: SoundChoice) {
    this.#choice = choice;
    try {
      this.#getStorage().setItem(KEY, JSON.stringify(choice));
    } catch {
      // Storage is full or blocked. Sound works all the same.
    }
  }

  #read() {
    try {
      const stored: unknown = JSON.parse(this.#getStorage().getItem(KEY) ?? 'null');
      return settingsSchema.safeParse(stored).data;
    } catch {
      return undefined;
    }
  }
}

export const soundSettings = new SoundSettings(() => window.localStorage);
