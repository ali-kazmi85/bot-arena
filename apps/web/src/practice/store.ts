import { z } from 'zod';
import { isQuotaError, randomId, type SaveProblem } from '../scripts/store.ts';
import { practiceMatchSchema, type PracticeMatch } from './match.ts';

/** Each match has a storage key of its own: this and its ID. */
export const MATCH_PREFIX = 'bot-arena:practice:';

/** How many matches are kept. The oldest one goes when another is run. */
export const KEPT = 10;

/** Raise this when the stored shape changes, and turn the older formats into the new one here. */
const FORMAT = 1;

/** Far more than the largest script needs. Longer data isn't parsed at all. */
const MAX_LENGTH = 200_000;

/** `playedAt` is in milliseconds, and later matches always have a later one. */
const recordSchema = z.strictObject({
  format: z.literal(FORMAT),
  playedAt: z.int().min(0),
  match: practiceMatchSchema,
});
const newerSchema = z.object({ format: z.int().min(FORMAT + 1) });
/** A match against a built-in bot that this release doesn't have. */
const withoutOpponentSchema = recordSchema.extend({
  match: practiceMatchSchema.extend({ opponent: z.string().regex(/^[a-z][a-z\d-]{0,39}$/) }),
});
const datedSchema = z.object({ playedAt: z.int().min(0) });

export type FoundMatch =
  /** `problem` is why it isn't stored, so that it's gone after a reload. */
  | { match: PracticeMatch; problem: Exclude<SaveProblem, 'too-big'> | null }
  | { match: null; reason: 'missing' | 'newer' | 'no-opponent' | 'damaged' };

export interface KeptMatch {
  id: string;
  /** In milliseconds, but it can be any whole number. */
  playedAt: number;
  found: FoundMatch;
}

/** Parses what storage holds, which can be anything. `null` if it's not JSON. */
function parse(raw: string): unknown {
  if (raw.length > MAX_LENGTH) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * The last practice matches, in this browser's storage. They only take the room that scripts leave:
 * `dropOldest` lets the scripts have it back. No method throws if storage does.
 */
export class PracticeStore {
  private readonly getStorage: () => Storage;
  /** Matches that couldn't be stored. They last as long as the page. */
  private readonly unsaved = new Map<string, { playedAt: number; found: FoundMatch }>();

  /** `getStorage` may throw, as `window.localStorage` does if the player blocks it. */
  constructor(getStorage: () => Storage) {
    this.getStorage = getStorage;
  }

  /** Keeps a match, and returns its ID. */
  add(match: PracticeMatch): string {
    const id = randomId();
    const others = this.list();
    // Later than the others, even if the computer's clock was set back.
    const playedAt = Math.max(Date.now(), (others[0]?.playedAt ?? 0) + 1);
    for (const old of others.slice(KEPT - 1)) this.remove(old.id);
    const raw = JSON.stringify({ format: FORMAT, playedAt, match });
    let problem = this.write(id, raw);
    while (problem === 'full' && this.dropOldest()) problem = this.write(id, raw);
    if (problem !== null) this.unsaved.set(id, { playedAt, found: { match, problem } });
    return id;
  }

  find(id: string): FoundMatch {
    const unsaved = this.unsaved.get(id);
    if (unsaved) return unsaved.found;
    const raw = this.read(id);
    if (raw === null) return { match: null, reason: 'missing' };
    const value = parse(raw);
    const { data } = recordSchema.safeParse(value);
    if (data) return { match: data.match, problem: null };
    if (newerSchema.safeParse(value).success) return { match: null, reason: 'newer' };
    const isWhole = withoutOpponentSchema.safeParse(value).success;
    return { match: null, reason: isWhole ? 'no-opponent' : 'damaged' };
  }

  /** Every match that is kept, the newest first, with those that can't be read at the end. */
  all(): KeptMatch[] {
    return this.list().map((kept) => ({ ...kept, found: this.find(kept.id) }));
  }

  /** Whether the browser lets the game look at what is stored. */
  isAvailable(): boolean {
    try {
      return this.getStorage().length >= 0;
    } catch {
      return false;
    }
  }

  /** The newest match that can be read, of any script or of one. */
  last(scriptId?: string): { id: string; match: PracticeMatch } | null {
    for (const { id } of this.list()) {
      const { match } = this.find(id);
      if (match && (scriptId === undefined || match.script.id === scriptId)) return { id, match };
    }
    return null;
  }

  /** Whether a match would be gone after a reload. */
  hasUnsaved(): boolean {
    return this.unsaved.size > 0;
  }

  /** Whether a stored match has a copy of this script, even one that can't be shown. */
  hasCopyOf(scriptId: string): boolean {
    return this.storedIds().some((id) => this.read(id)?.includes(JSON.stringify(scriptId)));
  }

  /** Makes room by removing the oldest stored match. Returns whether there was one. */
  readonly dropOldest = (): boolean => {
    const oldest = this.list().findLast(({ id }) => !this.unsaved.has(id));
    return oldest !== undefined && this.remove(oldest.id);
  };

  /** All matches, the newest first. Those that can't be read count as the oldest. */
  private list(): { id: string; playedAt: number }[] {
    const matches = [...this.unsaved].map(([id, { playedAt }]) => ({ id, playedAt }));
    for (const id of this.storedIds()) {
      const playedAt = datedSchema.safeParse(parse(this.read(id) ?? '')).data?.playedAt ?? 0;
      matches.push({ id, playedAt });
    }
    return matches.sort((a, b) => b.playedAt - a.playedAt);
  }

  private storedIds(): string[] {
    try {
      const storage = this.getStorage();
      return Array.from({ length: storage.length }, (_, index) => storage.key(index) ?? '')
        .filter((key) => key.startsWith(MATCH_PREFIX))
        .map((key) => key.slice(MATCH_PREFIX.length));
    } catch {
      return [];
    }
  }

  private read(id: string): string | null {
    try {
      return this.getStorage().getItem(MATCH_PREFIX + id);
    } catch {
      return null;
    }
  }

  private write(id: string, raw: string): 'full' | 'unavailable' | null {
    try {
      this.getStorage().setItem(MATCH_PREFIX + id, raw);
      return null;
    } catch (error) {
      return isQuotaError(error) ? 'full' : 'unavailable';
    }
  }

  private remove(id: string): boolean {
    this.unsaved.delete(id);
    try {
      this.getStorage().removeItem(MATCH_PREFIX + id);
      return true;
    } catch {
      return false;
    }
  }
}

/** The one store of this tab. */
export const practiceStore = new PracticeStore(() => window.localStorage);
