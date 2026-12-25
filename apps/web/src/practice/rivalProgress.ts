import { rivals, type Rival, type RivalId } from '@bot-arena/script/rivals';
import { z } from 'zod';
import { isQuotaError } from '../scripts/store.ts';
import type { OpponentId } from './opponents.ts';

export const PROGRESS_KEY = 'bot-arena:rivals';

/** `beaten` can have rivals that only another release knows. They're kept. */
const progressSchema = z.object({
  format: z.literal(1),
  beaten: z.array(z.string().regex(/^[a-z][a-z\d-]{0,39}$/)).max(100),
});

export type RivalStatus = 'locked' | 'open' | 'beaten';

/** Which rivals are beaten, by ID. */
export type Beaten = ReadonlySet<string>;

/** The ladder: a rival is open once all the ones before it are beaten. */
export function ladderOf(beaten: Beaten): { rival: Rival; status: RivalStatus }[] {
  let isOpen = true;
  return rivals.map((rival) => {
    const isBeaten = beaten.has(rival.id);
    const status = isBeaten ? 'beaten' : isOpen ? 'open' : 'locked';
    isOpen &&= isBeaten;
    return { rival, status };
  });
}

/** Whether a player may have a match against a bot of the game. Only a rival can be locked. */
export const isUnlocked = (opponent: OpponentId, beaten: Beaten): boolean =>
  ladderOf(beaten).every(({ rival, status }) => rival.id !== opponent || status !== 'locked');

/** The rival to take on next, or `undefined` once all are beaten. */
export const nextRival = (beaten: Beaten): Rival | undefined =>
  ladderOf(beaten).find(({ status }) => status === 'open')?.rival;

function parse(raw: string | null): string[] {
  try {
    return progressSchema.safeParse(JSON.parse(raw ?? 'null')).data?.beaten ?? [];
  } catch {
    return [];
  }
}

/**
 * The rivals that were beaten in this browser. Data that can't be read counts as none, and is
 * replaced when the next one is beaten. What can't be stored lasts until a reload. Nothing here
 * throws if storage does.
 */
export class RivalProgress {
  readonly #getStorage: () => Pick<Storage, 'getItem' | 'setItem'>;
  readonly #events: EventTarget;
  readonly #freeRoom: () => boolean;
  readonly #listeners = new Set<() => void>();
  /** Those that storage didn't take. */
  #unsaved: readonly RivalId[] = [];
  #raw: string | null | undefined;
  #beaten: Beaten = new Set();

  /**
   * `getStorage` may throw, as `window.localStorage` does if the player blocks it. `freeRoom` removes
   * something less important from storage, and returns false if there is nothing left.
   */
  constructor(
    getStorage: () => Pick<Storage, 'getItem' | 'setItem'>,
    events: EventTarget,
    freeRoom: () => boolean,
  ) {
    this.#getStorage = getStorage;
    this.#events = events;
    this.#freeRoom = freeRoom;
  }

  /** The same set until something changes. Other tabs use the same storage, so it always looks. */
  readonly getSnapshot = (): Beaten => {
    const raw = this.#read();
    if (raw !== this.#raw) {
      this.#raw = raw;
      this.#beaten = new Set([...parse(raw), ...this.#unsaved]);
    }
    return this.#beaten;
  };

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    this.#events.addEventListener('storage', listener);
    return () => {
      this.#listeners.delete(listener);
      this.#events.removeEventListener('storage', listener);
    };
  };

  /** Notes that a rival was beaten. Returns whether a reload would still know. */
  beat(id: RivalId): boolean {
    const beaten = [...new Set([...this.getSnapshot(), id])];
    const isSaved = this.#write(JSON.stringify({ format: 1, beaten }));
    this.#unsaved = isSaved ? [] : [...this.#unsaved, id];
    this.#raw = undefined;
    for (const listener of [...this.#listeners]) listener();
    return isSaved;
  }

  /** Whether this tab knows of a rival that a reload would forget. */
  hasUnsaved(): boolean {
    return this.#unsaved.length > 0;
  }

  #write(raw: string): boolean {
    for (;;) {
      try {
        this.#getStorage().setItem(PROGRESS_KEY, raw);
        return true;
      } catch (error) {
        if (!isQuotaError(error) || !this.#freeRoom()) return false;
      }
    }
  }

  #read(): string | null {
    try {
      return this.#getStorage().getItem(PROGRESS_KEY);
    } catch {
      return null;
    }
  }
}
