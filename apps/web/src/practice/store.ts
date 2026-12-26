import { ENGINE_VERSION } from '@bot-arena/engine';
import { z } from 'zod';
import { isQuotaError, randomId, type SaveProblem } from '../scripts/store.ts';
import { challengeSchema, isOver, type Challenge } from './challenge.ts';
import { practiceMatchSchema, type PracticeMatch } from './match.ts';
import { sameScript, sameStarts, startTestSchema, type StartTest } from './startTest.ts';

/** Each match has a storage key of its own: this and its ID. */
export const MATCH_PREFIX = 'bot-arena:practice:';
/** The same for a test of ten starts, which is one entry with what its ten matches share. */
export const TEST_PREFIX = 'bot-arena:starts:';

/** The same for a challenge of a rival. */
export const CHALLENGE_PREFIX = 'bot-arena:challenge:';

/** How many of each are kept. The oldest one goes when another is run. */
export const KEPT = 10;

/** Raise this when the stored shape changes, and turn the older formats into the new one here. */
const FORMAT = 1;

/** Far more than the largest script needs. Longer data isn't parsed at all. */
const MAX_LENGTH = 200_000;

/** `playedAt` is in milliseconds, and later matches always have a later one. */
const recordOf = <Match extends z.ZodType>(match: Match) =>
  z.strictObject({ format: z.literal(FORMAT), playedAt: z.int().min(0), match });
const newerSchema = z.object({ format: z.int().min(FORMAT + 1) });
/** The ID of a built-in bot that this release may not have. */
const anyOpponent = { opponent: z.string().regex(/^[a-z][a-z\d-]{0,39}$/) };
const datedSchema = z.object({ playedAt: z.int().min(0) });

/** A practice match, or the ten of a test or a challenge. */
type Kept = PracticeMatch | StartTest | Challenge;

export type Found<Match extends Kept> =
  /** `problem` is why it isn't stored, so that it's gone after a reload. */
  | { match: Match; problem: Exclude<SaveProblem, 'too-big'> | null }
  | { match: null; reason: 'missing' | 'newer' | 'no-opponent' | 'damaged' };
export type FoundMatch = Found<PracticeMatch>;

export interface KeptMatch<Match extends Kept = PracticeMatch> {
  id: string;
  /** In milliseconds, but it can be any whole number. */
  playedAt: number;
  found: Found<Match>;
}

/** What one kind of match looks like in storage. */
interface Kind<Match extends Kept> {
  prefix: string;
  record: z.ZodType<{ match: Match }>;
  /** The same against any opponent, also one that this release doesn't have. */
  withoutOpponent: z.ZodType;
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
 * The last matches of one kind, in this browser's storage. They only take the room that scripts
 * leave: `dropOldest` lets the scripts have it back. No method throws if storage does.
 */
class MatchStore<Match extends Kept> {
  private readonly kind: Kind<Match>;
  private readonly getStorage: () => Storage;
  private readonly freeRoom: () => boolean;
  /** Matches that couldn't be stored. They last as long as the page. */
  private readonly unsaved = new Map<string, { playedAt: number; found: Found<Match> }>();

  /**
   * `getStorage` may throw, as `window.localStorage` does if the player blocks it. `freeRoom` removes
   * something less important than these from storage, and returns false if there is nothing left.
   */
  constructor(kind: Kind<Match>, getStorage: () => Storage, freeRoom: () => boolean) {
    this.kind = kind;
    this.getStorage = getStorage;
    this.freeRoom = freeRoom;
  }

  /** Keeps a match, and returns its ID. */
  add(match: Match): string {
    const id = randomId();
    const others = this.list();
    // Later than the others, even if the computer's clock was set back.
    const playedAt = Math.max(Date.now(), (others[0]?.playedAt ?? 0) + 1);
    for (const old of others.slice(KEPT - 1)) this.remove(old.id);
    this.store(id, playedAt, match);
    return id;
  }

  /** Keeps a match as it is now, in place of what was kept under this ID. */
  update(id: string, match: Match): void {
    const playedAt = this.list().find((kept) => kept.id === id)?.playedAt ?? Date.now();
    this.unsaved.delete(id);
    this.store(id, playedAt, match);
  }

  find(id: string): Found<Match> {
    const unsaved = this.unsaved.get(id);
    if (unsaved) return unsaved.found;
    const raw = this.read(id);
    if (raw === null) return { match: null, reason: 'missing' };
    const value = parse(raw);
    const { data } = this.kind.record.safeParse(value);
    if (data) return { match: data.match, problem: null };
    if (newerSchema.safeParse(value).success) return { match: null, reason: 'newer' };
    const isWhole = this.kind.withoutOpponent.safeParse(value).success;
    return { match: null, reason: isWhole ? 'no-opponent' : 'damaged' };
  }

  /** Every match that is kept, the newest first, with those that can't be read at the end. */
  all(): KeptMatch<Match>[] {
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
  last(scriptId?: string): { id: string; playedAt: number; match: Match } | null {
    for (const { id, playedAt } of this.list()) {
      const { match } = this.find(id);
      if (match && (scriptId === undefined || match.script.id === scriptId))
        return { id, playedAt, match };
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

  /** Makes room by removing the oldest stored match but `spared`. Returns whether there was one. */
  readonly dropOldest = (spared?: string): boolean => {
    const oldest = this.list().findLast(({ id }) => id !== spared && !this.unsaved.has(id));
    return oldest !== undefined && this.remove(oldest.id);
  };

  /** All matches, the newest first. Those that can't be read count as the oldest. */
  private list(): { id: string; playedAt: number }[] {
    const matches = [...this.unsaved].map(([id, { playedAt }]) => ({ id, playedAt }));
    for (const id of this.storedIds()) {
      // An older state of it can still be stored.
      if (this.unsaved.has(id)) continue;
      const playedAt = datedSchema.safeParse(parse(this.read(id) ?? '')).data?.playedAt ?? 0;
      matches.push({ id, playedAt });
    }
    return matches.sort((a, b) => b.playedAt - a.playedAt);
  }

  /** Makes room for it if it has to. What still can't be stored stays in memory. */
  private store(id: string, playedAt: number, match: Match): void {
    const raw = JSON.stringify({ format: FORMAT, playedAt, match });
    let problem = this.write(id, raw);
    while (problem === 'full' && (this.freeRoom() || this.dropOldest(id)))
      problem = this.write(id, raw);
    if (problem !== null) this.unsaved.set(id, { playedAt, found: { match, problem } });
  }

  private storedIds(): string[] {
    try {
      const storage = this.getStorage();
      return Array.from({ length: storage.length }, (_, index) => storage.key(index) ?? '')
        .filter((key) => key.startsWith(this.kind.prefix))
        .map((key) => key.slice(this.kind.prefix.length));
    } catch {
      return [];
    }
  }

  private read(id: string): string | null {
    try {
      return this.getStorage().getItem(this.kind.prefix + id);
    } catch {
      return null;
    }
  }

  private write(id: string, raw: string): 'full' | 'unavailable' | null {
    try {
      this.getStorage().setItem(this.kind.prefix + id, raw);
      return null;
    } catch (error) {
      return isQuotaError(error) ? 'full' : 'unavailable';
    }
  }

  private remove(id: string): boolean {
    this.unsaved.delete(id);
    try {
      this.getStorage().removeItem(this.kind.prefix + id);
      return true;
    } catch {
      return false;
    }
  }
}

/** The last practice matches that were run one at a time. Tests make way for them. */
export class PracticeStore extends MatchStore<PracticeMatch> {
  constructor(getStorage: () => Storage, freeRoom = () => false) {
    const record = recordOf(practiceMatchSchema);
    const withoutOpponent = recordOf(practiceMatchSchema.extend(anyOpponent));
    super({ prefix: MATCH_PREFIX, record, withoutOpponent }, getStorage, freeRoom);
  }
}

/** The last tests of ten starts. They never push out anything else, since they can be run again. */
export class StartTestStore extends MatchStore<StartTest> {
  constructor(getStorage: () => Storage) {
    const record = recordOf(startTestSchema);
    const withoutOpponent = recordOf(startTestSchema.extend(anyOpponent));
    super({ prefix: TEST_PREFIX, record, withoutOpponent }, getStorage, () => false);
  }

  /** Keeps a test, unless it's the last one over again. Returns the ID it has. */
  keep(test: StartTest): string {
    const last = this.last(test.script.id);
    if (!last) return this.add(test);
    const checksums = ({ starts }: StartTest) => starts.map(({ checksum }) => checksum).join();
    const isSame =
      last.match.name === test.name &&
      sameStarts(last.match, test) &&
      sameScript(last.match, test) &&
      checksums(last.match) === checksums(test);
    return isSame ? last.id : this.add(test);
  }

  /**
   * The tests before this one from the same starts, but with another version of the script, the
   * newest first. They're only for `findBefore`, since the game may have changed since. Those by
   * another version of the engine are left out already.
   */
  earlier(id: string): StartTest[] {
    const tests = this.all();
    const index = tests.findIndex((test) => test.id === id);
    const test = tests[index]?.found.match;
    if (test?.engineVersion !== ENGINE_VERSION) return [];
    return tests
      .slice(index + 1)
      .flatMap(({ found }) => found.match ?? [])
      .filter(
        (other) =>
          other.script.id === test.script.id &&
          other.engineVersion === ENGINE_VERSION &&
          sameStarts(other, test) &&
          !sameScript(other, test),
      );
  }
}

/** The last challenges of rivals. Tests make way for them, as for matches. */
export class ChallengeStore extends MatchStore<Challenge> {
  constructor(getStorage: () => Storage, freeRoom = () => false) {
    const record = recordOf(challengeSchema);
    const withoutOpponent = recordOf(challengeSchema.extend(anyOpponent));
    super({ prefix: CHALLENGE_PREFIX, record, withoutOpponent }, getStorage, freeRoom);
  }

  /** The newest challenge, if the player hasn't seen all of its results yet, or else `null`. */
  unfinished(): { id: string; match: Challenge } | null {
    const last = this.last();
    return last && !isOver(last.match) ? last : null;
  }

  /** Notes that the first `shown` results have been seen. Another tab can be further already. */
  show(id: string, challenge: Challenge, shown: number): Challenge {
    const kept = this.find(id).match;
    const next = { ...challenge, shown: Math.max(shown, kept?.shown ?? 0) };
    this.update(id, next);
    return next;
  }
}

/** The stores of this tab. */
export const startTests = new StartTestStore(() => window.localStorage);
export const practiceStore = new PracticeStore(
  () => window.localStorage,
  () => startTests.dropOldest(),
);
export const challenges = new ChallengeStore(
  () => window.localStorage,
  () => startTests.dropOldest(),
);

/**
 * Makes room for the rivals that are beaten, which takes very little: tests go first, then challenges
 * but not the last one, which is on the screen, and then matches. Returns whether there was one.
 */
export const makeRoomForProgress = (stores = { startTests, challenges, practiceStore }) =>
  stores.startTests.dropOldest() ||
  stores.challenges.dropOldest(stores.challenges.last()?.id) ||
  stores.practiceStore.dropOldest();

/** Makes room for a script: tests go first, then matches, then challenges. Returns whether there was one. */
export const dropOldestMatch = () =>
  startTests.dropOldest() || practiceStore.dropOldest() || challenges.dropOldest();
