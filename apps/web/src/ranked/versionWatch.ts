import type { Version } from '@bot-arena/contracts';
import type { Answer, Ask } from './api.ts';
import { askedPause, HIDDEN_PAUSE, PAUSE, pauseAfter } from './pauses.ts';

export interface Watched {
  /** The newest that the server said. `null` until it has. */
  version: Version | null;
  /** Why there is nothing to show, and nothing more to ask. */
  end: 'signed-out' | 'not-found' | null;
  /** Why the last try said nothing about the version. It goes on asking. */
  trouble: 'cut-off' | 'rate-limited' | null;
  /** Whether nothing has moved for a while, as when the run has to be picked up again. */
  isSlow: boolean;
}

export interface WatchedPage {
  ask: Ask;
  isHidden: () => boolean;
  /** Calls back after so many milliseconds, unless what it returns is called before. */
  wait: (milliseconds: number, done: () => void) => () => void;
  /** A clock for measuring, in milliseconds. */
  now: () => number;
}

/** After so long without a step, the page says that it takes longer. A step takes a second or two. */
export const SLOW_AFTER = 8_000;

const stepOf = ({ ranking }: Version) =>
  ranking.status === 'ranking'
    ? `${ranking.matchesTotal} ${ranking.matchesPlayed} ${ranking.series.length}`
    : ranking.status;

/**
 * Follows a version while it's being ranked. It asks again only after the last answer, and never
 * twice at a time. Once the ranking has ended it stops, until `refresh`.
 */
export class VersionWatch {
  private readonly page: WatchedPage;
  private readonly id: string;
  private readonly listeners = new Set<() => void>();
  private watched: Watched = { version: null, end: null, trouble: null, isSlow: false };
  private asking: AbortController | undefined;
  private stopWaiting: (() => void) | undefined;
  /** The server asked not to be asked before this time. */
  private notBefore = -Infinity;
  /** How many tries in a row got no answer. */
  private failures = 0;
  private step = '';
  private steppedAt = 0;

  constructor(page: WatchedPage, id: string) {
    this.page = page;
    this.id = id;
  }

  readonly getSnapshot = (): Watched => this.watched;

  /** It asks as long as someone listens. */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    if (this.listeners.size === 1) this.refresh();
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) this.pause();
    };
  };

  /** Asks now, unless it's asking already, or as soon as the server lets it. */
  readonly refresh = (): void => {
    if (this.asking) return;
    if (this.page.now() < this.notBefore) this.askAfter(0);
    else void this.look();
  };

  /** Takes over what another request said, which is newer than any answer still on its way. */
  readonly take = (version: Version): void => {
    this.pause();
    this.accept({ value: version });
  };

  private pause(): void {
    this.asking?.abort();
    this.asking = undefined;
    this.stopWaiting?.();
    this.stopWaiting = undefined;
  }

  private async look(): Promise<void> {
    this.pause();
    const asking = new AbortController();
    this.asking = asking;
    const answer = await this.page.ask('getVersion', { id: this.id, signal: asking.signal });
    if (this.asking !== asking) return;
    this.asking = undefined;
    this.accept(answer);
  }

  private accept(answer: Answer<'getVersion'>): void {
    if (!answer.refusal) {
      const version = answer.value;
      this.failures = 0;
      const step = stepOf(version);
      if (step !== this.step) Object.assign(this, { step, steppedAt: this.page.now() });
      const isRanking = version.ranking.status === 'ranking';
      const isSlow = isRanking && this.page.now() - this.steppedAt >= SLOW_AFTER;
      this.publish({ version, end: null, trouble: null, isSlow });
      if (isRanking) this.askAfter(this.page.isHidden() ? HIDDEN_PAUSE : PAUSE);
      return;
    }
    const { error, retryAfter } = answer.refusal;
    if (error === 'signed-out' || error === 'not-found' || error === 'invalid-request') {
      const end = error === 'signed-out' ? error : 'not-found';
      this.publish({ version: null, end, trouble: null, isSlow: false });
      return;
    }
    const trouble = error === 'rate-limited' ? error : 'cut-off';
    if (trouble === 'rate-limited') this.notBefore = this.page.now() + askedPause(retryAfter);
    this.publish({ ...this.watched, trouble });
    this.askAfter(pauseAfter(this.failures, retryAfter, this.page.isHidden()));
    this.failures += 1;
  }

  private askAfter(pause: number): void {
    this.stopWaiting?.();
    const time = Math.max(pause, this.notBefore - this.page.now());
    this.stopWaiting = this.page.wait(time, this.refresh);
  }

  private publish(watched: Watched): void {
    this.watched = watched;
    for (const listener of this.listeners) listener();
  }
}
