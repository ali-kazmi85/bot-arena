import type { Clock } from './clock.ts';
import { askedPause, pauseAfter } from './pauses.ts';

/** Why there is no answer, as in `Refusal`. */
export interface Failure {
  error: string;
  /** How long the server asks to wait, in seconds. */
  retryAfter?: number;
}
type Load<Value, Reason> = (
  key: string,
  signal: AbortSignal,
) => Promise<{ value: Value; refusal?: never } | { refusal: Reason }>;

export interface Loaded<Value, Reason> {
  /** What is wanted. */
  key: string | null;
  /** The last thing that came. While `key` is on its way, it's still the one before. */
  shown: { key: string; value: Value } | null;
  /** Why `key` isn't there. It stays while it's asked for again. */
  refusal: Reason | null;
  isAsking: boolean;
}

/**
 * Loads one thing at a time from the server, such as a page of a list. However quickly someone goes
 * from page to page, it waits for the request that is on its way, and then asks only for the last one
 * they wanted. If the server asks to be left alone, it goes on by itself after that time, and not
 * before. After any other failure it waits for `retry`.
 */
export class Loader<Value, Reason extends Failure> {
  private readonly clock: Clock;
  private readonly load: Load<Value, Reason>;
  private readonly listeners = new Set<() => void>();
  private state: Loaded<Value, Reason> = {
    key: null,
    shown: null,
    refusal: null,
    isAsking: false,
  };
  private asking: AbortController | undefined;
  private stopWaiting: (() => void) | undefined;
  /** The server asked not to be asked before this time. */
  private notBefore = -Infinity;
  /** How often in a row it did. */
  private limited = 0;

  constructor(clock: Clock, load: Load<Value, Reason>) {
    this.clock = clock;
    this.load = load;
  }

  readonly getSnapshot = (): Loaded<Value, Reason> => this.state;

  /** It asks as long as someone listens. */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    if (this.listeners.size === 1 && !this.isDone()) this.go();
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size > 0) return;
      this.asking?.abort();
      this.asking = undefined;
      this.stopWaiting?.();
    };
  };

  readonly want = (key: string): void => {
    if (key === this.state.key) return;
    const isLimited = this.clock.now() < this.notBefore;
    this.publish({ key, refusal: isLimited ? this.state.refusal : null });
    if (this.listeners.size > 0 && !this.isDone()) this.go();
  };

  /** Asks again for what couldn't be loaded. */
  readonly retry = (): void => {
    if (this.state.refusal) this.go();
  };

  private isDone(): boolean {
    const { key, shown, refusal } = this.state;
    return key === null || (shown?.key === key && !refusal);
  }

  private go(): void {
    if (this.asking) return;
    this.stopWaiting?.();
    const pause = this.notBefore - this.clock.now();
    if (pause > 0) this.goAfter(pause);
    else void this.ask();
  }

  private goAfter(pause: number): void {
    this.stopWaiting?.();
    this.stopWaiting = this.clock.wait(pause, () => {
      this.go();
    });
  }

  private async ask(): Promise<void> {
    const { key } = this.state;
    if (key === null) return;
    const asking = new AbortController();
    this.asking = asking;
    this.publish({ isAsking: true });
    const answer = await this.load(key, asking.signal);
    if (this.asking !== asking) return;
    this.asking = undefined;
    const isWanted = key === this.state.key;
    if (answer.refusal?.error === 'rate-limited') {
      const { retryAfter } = answer.refusal;
      this.notBefore = this.clock.now() + askedPause(retryAfter);
      this.publish({ refusal: answer.refusal, isAsking: false });
      this.goAfter(pauseAfter(this.limited, retryAfter, this.clock.isHidden()));
      this.limited += 1;
      return;
    }
    this.limited = 0;
    if (!isWanted) {
      this.publish({ isAsking: false });
      if (!this.isDone()) this.go();
    } else if ('value' in answer) {
      this.publish({ shown: { key, value: answer.value }, refusal: null, isAsking: false });
    } else this.publish({ refusal: answer.refusal, isAsking: false });
  }

  private publish(change: Partial<Loaded<Value, Reason>>): void {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener();
  }
}
