import { z } from 'zod';

export const UNSEEN_KEY = 'bot-arena:unseen';
/** How many versions it remembers. Only the last one matters, unless a ranking failed. */
const KEPT = 5;

const shownSchema = z.object({ id: z.string().min(1).max(100), shown: z.int().min(0).max(1000) });
const unseenSchema = z.object({ format: z.literal(1), versions: z.array(shownSchema).max(KEPT) });
type Shown = z.infer<typeof shownSchema>;
type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function parse(raw: string | null): Shown[] {
  try {
    return unseenSchema.safeParse(JSON.parse(raw ?? 'null')).data?.versions ?? [];
  } catch {
    return [];
  }
}

/**
 * The versions whose ranked results the player still has to see, and how many of them they've seen.
 * A version that isn't here has been seen, so its results are there at once. That's also so if this
 * can't be read. If it can't be stored, it lasts until a reload. Nothing here throws if storage does.
 */
export class Unseen {
  readonly #getStorage: () => StorageLike;
  readonly #events: EventTarget;
  readonly #listeners = new Set<() => void>();
  /** Used in place of storage once that doesn't take anything. */
  #unsaved: Shown[] | null = null;

  /** `getStorage` may throw, as `window.localStorage` does if the player blocks it. */
  constructor(getStorage: () => StorageLike, events: EventTarget) {
    this.#getStorage = getStorage;
    this.#events = events;
  }

  /** How many results the player has seen, or `undefined` if that's all of them. */
  shownOf(id: string): number | undefined {
    return this.#versions().find((version) => version.id === id)?.shown;
  }

  /** Every version with something left to see. */
  all(): readonly Shown[] {
    return this.#versions();
  }

  /** Notes that the results of a version are still to be seen, from this many on. */
  start(id: string, shown: number): void {
    const others = this.#versions().filter((version) => version.id !== id);
    // It never goes back, since another tab can be ahead.
    const most = Math.max(shown, this.shownOf(id) ?? 0);
    this.#write([{ id, shown: most }, ...others].slice(0, KEPT));
  }

  /**
   * Notes that the player has seen this many. It does nothing for a version that isn't here: another
   * window may just have shown them all.
   */
  note(id: string, shown: number): void {
    if (this.shownOf(id) !== undefined) this.start(id, shown);
    // This window may not have heard of that yet.
    else this.#tell();
  }

  /** Notes that the player has seen them all. */
  finish(id: string): void {
    this.#write(this.#versions().filter((version) => version.id !== id));
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    this.#events.addEventListener('storage', listener);
    return () => {
      this.#listeners.delete(listener);
      this.#events.removeEventListener('storage', listener);
    };
  };

  #versions(): Shown[] {
    if (this.#unsaved) return this.#unsaved;
    try {
      return parse(this.#getStorage().getItem(UNSEEN_KEY));
    } catch {
      return [];
    }
  }

  #write(versions: Shown[]): void {
    try {
      const storage = this.#getStorage();
      if (versions.length === 0) storage.removeItem(UNSEEN_KEY);
      else storage.setItem(UNSEEN_KEY, JSON.stringify({ format: 1, versions }));
      this.#unsaved = null;
    } catch {
      this.#unsaved = versions;
    }
    this.#tell();
  }

  #tell(): void {
    for (const listener of [...this.#listeners]) listener();
  }
}
