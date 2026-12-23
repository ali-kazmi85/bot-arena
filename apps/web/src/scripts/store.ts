import { hasLostDraft, sameContent, type Content, type Script } from './content.ts';
import { freeName } from './names.ts';
import { readRecord, writeRecord } from './record.ts';

/** Each script has a storage key of its own, so that a damaged one can't take others with it. */
export const KEY_PREFIX = 'bot-arena:script:';

/** Why a script's latest changes aren't stored. */
export type SaveProblem = 'full' | 'unavailable' | 'too-big';

export interface SavedScript extends Script {
  id: string;
  /** Set while this tab holds changes that storage doesn't have. */
  problem: SaveProblem | null;
  /** Changes when another tab changes the content. Pass it to `save`. */
  version: number;
  /** The script that got this tab's changes, after another tab changed this one first. */
  copyId: string | null;
}

/** Stored data that this release can't read. It's kept as it is until the player deletes it. */
export interface UnreadableScript {
  id: string;
  raw: string;
  reason: 'newer' | 'damaged';
  name: string | null;
}

/** A script this tab had when something else took it out of storage. */
export interface RemovedScript extends Script {
  version: number;
}

export interface Snapshot {
  /** In order of name. */
  scripts: readonly SavedScript[];
  unreadable: readonly UnreadableScript[];
  /** By ID. */
  removed: ReadonlyMap<string, RemovedScript>;
  /** Whether the browser lets the page read its storage. */
  available: boolean;
}

interface Entry {
  /** What storage held when last looked at. `null` if the script was never stored. */
  raw: string | null;
  /** The script in `raw`, or a new one. */
  script: Script;
  /** What this tab has changed since, and couldn't store. */
  changes: Partial<Script>;
  problem: SaveProblem | null;
  version: number;
  copyId: string | null;
}

const current = ({ script, changes }: Entry): Script => ({ ...script, ...changes });

/** Works without a secure context, unlike `crypto.randomUUID`. */
export const randomId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');

const collator = new Intl.Collator('en', { numeric: true });
const byName = (a: SavedScript, b: SavedScript) =>
  collator.compare(a.name, b.name) ||
  collator.compare(a.content.type, b.content.type) ||
  collator.compare(a.id, b.id);

export const isQuotaError = (error: unknown) =>
  error instanceof DOMException &&
  ['QuotaExceededError', 'NS_ERROR_DOM_QUOTA_REACHED'].includes(error.name);

/**
 * The player's scripts, in this browser's storage. Other tabs use the same storage, so every
 * change first looks at what is there now. What can't be stored stays in memory, marked with a
 * `problem`. No method throws if storage does.
 */
export class ScriptStore {
  private readonly getStorage: () => Storage | null;
  private readonly events: EventTarget;
  private readonly newId: () => string;
  private readonly freeRoom: () => boolean;
  private readonly entries = new Map<string, Entry>();
  private readonly unreadable = new Map<string, UnreadableScript>();
  private readonly removed = new Map<string, RemovedScript>();
  /** Where changes based on an outdated version went. */
  private readonly copies = new Map<number, string>();
  private readonly listeners = new Set<() => void>();
  private versions = 0;
  private available = true;
  private snapshot: Snapshot;

  /**
   * `getStorage` may throw, as `window.localStorage` does if the player blocks it. `freeRoom` removes
   * something less important than a script from storage, and returns false if there is nothing left.
   */
  constructor(
    getStorage: () => Storage | null,
    events: EventTarget,
    newId = randomId,
    freeRoom = () => false,
  ) {
    this.getStorage = getStorage;
    this.events = events;
    this.newId = newId;
    this.freeRoom = freeRoom;
    this.syncAll();
    this.snapshot = this.takeSnapshot();
  }

  readonly getSnapshot = (): Snapshot => this.snapshot;

  readonly subscribe = (listener: () => void): (() => void) => {
    if (this.listeners.size === 0) {
      this.events.addEventListener('storage', this.onStorage);
      // A page that comes back from the browser's cache has missed the events in between.
      this.events.addEventListener('pageshow', this.refresh);
      this.refresh();
    }
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size > 0) return;
      this.events.removeEventListener('storage', this.onStorage);
      this.events.removeEventListener('pageshow', this.refresh);
    };
  };

  /** Looks at storage again, and tries again to store what couldn't be. */
  readonly refresh = (): void => {
    this.syncAll();
    this.storeChanges();
    this.publish();
  };

  /** Adds a script under a name that is free among scripts of its type, and returns its ID. */
  add(script: Script): string {
    const id = this.insert(script);
    this.publish();
    return id;
  }

  /**
   * Stores new content. `version` is the one that the content was based on. If another tab has
   * changed the script since, both are kept: this content goes to a copy.
   */
  save(id: string, version: number, content: Content): void {
    this.sync(id);
    this.saveSynced(id, version, content);
    this.publish();
  }

  /** The name has to be valid. Changes made to the content elsewhere stay. */
  rename(id: string, name: string): void {
    this.sync(id);
    const entry = this.entries.get(id);
    if (entry) {
      entry.changes.name = name;
      this.store(id, entry);
    }
    this.publish();
  }

  /** Returns false if the browser refused. */
  delete(id: string): boolean {
    this.sync(id);
    const entry = this.entries.get(id);
    const done = !entry || entry.raw === null || this.erase(id);
    if (done) this.entries.delete(id);
    this.storeChanges();
    this.publish();
    return done;
  }

  /** Deletes data that can't be read, unless it's no longer the data the player was shown. */
  deleteUnreadable({ id, raw }: UnreadableScript): boolean {
    this.sync(id);
    const isSame = this.unreadable.get(id)?.raw === raw;
    const done = !isSame || this.erase(id);
    if (isSame && done) this.unreadable.delete(id);
    this.storeChanges();
    this.publish();
    return done;
  }

  /** Stores a removed script again, as a new one, and returns its ID. */
  restore(id: string): string | null {
    const script = this.removed.get(id);
    if (!script) return null;
    this.removed.delete(id);
    return this.add({ name: script.name, content: script.content });
  }

  private readonly onStorage = (event: Event): void => {
    const { key } = event as StorageEvent;
    // Without a key, all of storage was cleared.
    if (key === null) this.syncAll();
    else if (key.startsWith(KEY_PREFIX)) this.sync(key.slice(KEY_PREFIX.length));
    this.storeChanges();
    this.publish();
  };

  private takeSnapshot(): Snapshot {
    const scripts = [...this.entries].map(([id, entry]): SavedScript => {
      const { problem, version, copyId } = entry;
      return { id, ...current(entry), problem, version, copyId };
    });
    return {
      scripts: scripts.sort(byName),
      unreadable: [...this.unreadable.values()],
      removed: new Map(this.removed),
      available: this.available,
    };
  }

  private publish(): void {
    this.snapshot = this.takeSnapshot();
    for (const listener of this.listeners) listener();
  }

  /** Uses storage. Returns the problem if it can't be used. */
  private use<T>(action: (storage: Storage) => T): { value: T } | { problem: SaveProblem } {
    try {
      const storage = this.getStorage();
      return storage ? { value: action(storage) } : { problem: 'unavailable' };
    } catch (error) {
      return { problem: isQuotaError(error) ? 'full' : 'unavailable' };
    }
  }

  /** What storage has for a script now: `null` if nothing, `undefined` if it can't be read. */
  private read(id: string): string | null | undefined {
    const read = this.use((storage) => storage.getItem(KEY_PREFIX + id));
    this.available = 'value' in read;
    return 'value' in read ? read.value : undefined;
  }

  private syncAll(): void {
    const keys = this.use((storage) =>
      Array.from({ length: storage.length }, (_, index) => storage.key(index)),
    );
    this.available = 'value' in keys;
    if (!('value' in keys)) return;
    const ids = keys.value
      .filter((key) => key?.startsWith(KEY_PREFIX))
      .map((key) => key?.slice(KEY_PREFIX.length) ?? '');
    for (const id of new Set([...ids, ...this.entries.keys(), ...this.unreadable.keys()])) {
      this.sync(id);
    }
  }

  /** Takes over what storage has for one script now, without losing what this tab has. */
  private sync(id: string): void {
    const raw = this.read(id);
    if (raw === undefined) return;
    const entry = this.entries.get(id);
    if (raw === (entry?.raw ?? this.unreadable.get(id)?.raw ?? null)) return;

    this.unreadable.delete(id);
    const record = raw === null ? null : readRecord(raw);
    if (!record?.ok) {
      if (raw !== null && record) {
        this.unreadable.set(id, { id, raw, reason: record.reason, name: record.name });
      }
      if (entry) {
        this.entries.delete(id);
        this.removed.set(id, { ...current(entry), version: entry.version });
      }
      return;
    }
    const { script } = record;
    if (entry?.raw && sameContent(script.content, entry.script.content)) {
      Object.assign(entry, { raw, script });
      return;
    }
    const unsaved = entry && (entry.raw === null ? current(entry).content : entry.changes.content);
    const isConflict = unsaved !== undefined && !sameContent(unsaved, script.content);
    // A new name that couldn't be stored yet still applies to a script that was.
    const name = entry?.raw ? entry.changes.name : undefined;
    this.entries.set(id, {
      raw,
      script,
      changes: name === undefined ? {} : { name },
      problem: name === undefined ? null : (entry?.problem ?? null),
      version: this.nextVersion(),
      copyId: entry && isConflict ? this.copy(entry, unsaved) : (entry?.copyId ?? null),
    });
  }

  private saveSynced(id: string, version: number, content: Content): void {
    const entry = this.entries.get(id);
    if (!entry) {
      const removed = this.removed.get(id);
      if (removed) this.removed.set(id, { ...removed, content });
      return;
    }
    if (entry.version === version) {
      entry.changes.content = content;
      this.store(id, entry);
      return;
    }
    const copyId = this.copies.get(version);
    const copy = copyId === undefined ? undefined : this.entries.get(copyId);
    if (copyId !== undefined && copy) {
      this.sync(copyId);
      this.saveSynced(copyId, copy.version, content);
    } else if (!sameContent(current(entry).content, content)) {
      entry.copyId = this.copy({ ...entry, version }, content);
    }
  }

  /** Keeps content that was based on `entry`'s version as a script of its own. */
  private copy(entry: Entry, content: Content): string {
    const id = this.insert({ name: current(entry).name, content });
    this.copies.set(entry.version, id);
    return id;
  }

  private insert({ name, content }: Script): string {
    const isTaken = (id: string) =>
      this.entries.has(id) ||
      this.removed.has(id) ||
      this.unreadable.has(id) ||
      typeof this.read(id) === 'string';
    let id = this.newId();
    while (isTaken(id)) id = this.newId();

    const names = [...this.entries.values()]
      .map(current)
      .filter((other) => other.content.type === content.type)
      .map((other) => other.name);
    const entry: Entry = {
      raw: null,
      script: { name: freeName(name, names), content },
      changes: {},
      problem: null,
      version: this.nextVersion(),
      copyId: null,
    };
    this.entries.set(id, entry);
    this.store(id, entry);
    return id;
  }

  private store(id: string, entry: Entry): void {
    const script = current(entry);
    const raw = writeRecord(script);
    const record = readRecord(raw);
    if (!record.ok || (hasLostDraft(record.script.content) && !hasLostDraft(script.content))) {
      entry.problem = 'too-big';
      return;
    }
    // Without knowing what is there, writing could undo another tab's change.
    if (!this.available) {
      entry.problem = 'unavailable';
      return;
    }
    const tryToWrite = () =>
      this.use((storage) => {
        storage.setItem(KEY_PREFIX + id, raw);
      });
    let write = tryToWrite();
    while ('problem' in write && write.problem === 'full' && this.freeRoom()) write = tryToWrite();
    if ('problem' in write) entry.problem = write.problem;
    else Object.assign(entry, { raw, script: record.script, changes: {}, problem: null });
  }

  private storeChanges(): void {
    for (const [id, entry] of [...this.entries]) {
      if (entry.problem === null) continue;
      this.sync(id);
      const now = this.entries.get(id);
      if (now?.problem) this.store(id, now);
    }
  }

  private erase(id: string): boolean {
    const erased = this.use((storage) => {
      storage.removeItem(KEY_PREFIX + id);
    });
    return 'value' in erased;
  }

  private nextVersion(): number {
    this.versions += 1;
    return this.versions;
  }
}
