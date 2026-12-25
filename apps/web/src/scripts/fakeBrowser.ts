import { RivalProgress } from '../practice/rivalProgress.ts';
import {
  ChallengeStore,
  makeRoomForProgress,
  PracticeStore,
  StartTestStore,
} from '../practice/store.ts';
import { ScriptStore } from './store.ts';

/** For tests: storage that several tabs share, as in a browser, and that can be made to fail. */
export class FakeBrowser {
  readonly data = new Map<string, string>();
  /** Characters of room, keys included. */
  quota = 5_000_000;
  /** Set to make every use of storage fail. */
  blocked = false;
  /** Whether other tabs hear of a change at once, or only when a test calls `deliver`. */
  delay = false;
  private readonly tabs: { events: EventTarget; waiting: (string | null)[] }[] = [];
  private ids = 0;

  /** Opens a tab. Its script store hears of other tabs' changes, but not of its own. */
  openTab(newId = () => `id${(this.ids += 1)}`) {
    const events = new EventTarget();
    const tab = { events, waiting: [] };
    this.tabs.push(tab);
    const getStorage = () => this.storageFor(events);
    const tests = new StartTestStore(getStorage);
    const practice = new PracticeStore(getStorage, () => tests.dropOldest());
    const challenges = new ChallengeStore(getStorage, () => tests.dropOldest());
    const progress = new RivalProgress(getStorage, events, () =>
      makeRoomForProgress({ startTests: tests, challenges, practiceStore: practice }),
    );
    const freeRoom = () => tests.dropOldest() || practice.dropOldest() || challenges.dropOldest();
    const store = new ScriptStore(getStorage, events, newId, freeRoom);
    const stop = store.subscribe(() => undefined);
    return { store, practice, tests, challenges, progress, events, stop };
  }

  /** Changes a key as another program or an older release would, and tells every tab. */
  write(key: string, value: string | null) {
    if (value === null) this.data.delete(key);
    else this.data.set(key, value);
    this.tell(null, key);
  }

  clear() {
    this.data.clear();
    this.tell(null, null);
  }

  /** Delivers one waiting event of one tab. */
  deliver(tab: number, index = 0) {
    const [key] = this.tabs[tab]?.waiting.splice(index, 1) ?? [];
    if (key !== undefined) this.dispatch(this.tabs[tab]?.events, key);
  }

  waiting(tab: number) {
    return this.tabs[tab]?.waiting.length ?? 0;
  }

  private dispatch(events: EventTarget | undefined, key: string | null) {
    events?.dispatchEvent(Object.assign(new Event('storage'), { key }));
  }

  private tell(from: EventTarget | null, key: string | null) {
    for (const { events, waiting } of this.tabs) {
      if (events === from) continue;
      if (this.delay) waiting.push(key);
      else this.dispatch(events, key);
    }
  }

  private storageFor(events: EventTarget): Storage {
    if (this.blocked) throw new DOMException('Blocked', 'SecurityError');
    const { data } = this;
    return {
      get length() {
        return data.size;
      },
      key: (index) => [...data.keys()][index] ?? null,
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => {
        const others = [...data].filter(([other]) => other !== key).flat();
        if (others.concat(key, value).join('').length > this.quota) {
          throw new DOMException('Full', 'QuotaExceededError');
        }
        data.set(key, value);
        this.tell(events, key);
      },
      removeItem: (key) => {
        if (data.delete(key)) this.tell(events, key);
      },
      clear: () => {
        this.clear();
      },
    };
  }
}
