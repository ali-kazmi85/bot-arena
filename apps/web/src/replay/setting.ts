import type { z } from 'zod';

type Store = Pick<Storage, 'getItem' | 'setItem'>;

/**
 * Something that the player chose, in this browser's storage. If the browser can't store it, it lasts
 * until a reload. `getStorage` may throw, as `window.localStorage` does if the player blocks it.
 */
export class Setting<T> {
  readonly #key: string;
  readonly #schema: z.ZodType<T>;
  readonly #getDefault: () => T;
  readonly #getStorage: () => Store;
  #choice: T | undefined;

  constructor(key: string, schema: z.ZodType<T>, getDefault: () => T, getStorage: () => Store) {
    this.#key = key;
    this.#schema = schema;
    this.#getDefault = getDefault;
    this.#getStorage = getStorage;
  }

  get choice(): T {
    this.#choice ??= this.#read();
    return this.#choice ?? this.#getDefault();
  }

  save(choice: T) {
    this.#choice = choice;
    try {
      this.#getStorage().setItem(this.#key, JSON.stringify(choice));
    } catch {
      // Storage is full or blocked. The choice works all the same.
    }
  }

  #read() {
    try {
      const stored: unknown = JSON.parse(this.#getStorage().getItem(this.#key) ?? 'null');
      return this.#schema.safeParse(stored).data;
    } catch {
      return undefined;
    }
  }
}
