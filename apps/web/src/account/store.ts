import type { ApiErrorCode, Me } from '@bot-arena/contracts';
import type { Clock } from '../ranked/clock.ts';
import { askedPause, pauseAfter } from '../ranked/pauses.ts';
import { retryAfterOf } from '../retryAfter.ts';

export type Account =
  /** `hasExpired` is for someone who was signed in, until the server said otherwise. */
  | { kind: 'signed-out'; hasExpired?: true }
  /** The server hasn't said yet who is signed in. */
  | { kind: 'loading' }
  | { kind: 'signed-in'; me: Me }
  /**
   * Someone may be signed in, but the server can't be reached or can't say. If it asked to wait, in
   * seconds, the store asks again by itself after that.
   */
  | { kind: 'unavailable'; retryAfter?: number };

/**
 * `failed` is anything that trying again could solve. `other-player` is another sign-in than the
 * one that the name was for, which may have come before or after it was saved.
 */
export type NameResult =
  | 'saved'
  | 'name-taken'
  | 'name-reserved'
  | 'invalid-request'
  | 'rate-limited'
  | 'signed-out'
  | 'other-player'
  | 'failed';

/**
 * What is known after signing out went wrong. `failed` if the server refused, so the player is still
 * signed in. `unknown` if there was no clear answer: the server may have done it, or may do it later.
 * Only “signed out”, signing out again or another sign-in settles that. “Signed in” doesn't, because
 * it can come before a slow database gets to it, nor does a refusal of a later try.
 */
export type SignOutTrouble = 'unknown' | 'failed';

/** What the store needs from the browser. */
export interface AccountPage extends Clock {
  /** Rejects if there is no answer. */
  fetch: (path: string, init?: RequestInit) => Promise<Response>;
  /** Everything a page can read of its cookies. */
  cookies: () => string;
  /** Changes one of them, as `document.cookie` does. */
  setCookie: (cookie: string) => void;
  /** From 0 up to 1. */
  random: () => number;
}

/** Random for each sign-in, and gone when nobody is signed in. The server sets it. */
const HINT = 'bot-arena-signed-in';

/** After this many milliseconds, coming back to the tab asks the server again. */
export const FRESH_TIME = 60_000;
/** How long the server can take, in milliseconds. */
const TIMEOUT = 15_000;

/**
 * The pauses while it isn't known whether signing out worked, in milliseconds. They double from the
 * first to the longest, and each gets up to half as much on top, so that players who were hit by
 * the same outage don't all ask at once.
 */
const FIRST_PAUSE = 5_000;
const LONGEST_PAUSE = 60_000;
/** Some ten minutes. After that, only the player's coming back or going on asks. */
const MAX_TRIES = 11;

/** Only for signed-in players, so that visitors don't download the contracts for the header. */
const readMe = async (response: Response): Promise<Me> => {
  const { meSchema } = await import('@bot-arena/contracts');
  return meSchema.parse(await response.json());
};

const readRefusal = async (response: Response) =>
  ((await response.json()) as { error: ApiErrorCode } | null)?.error;

/**
 * Who is signed in, for the whole tab. Someone who isn't makes no request at all: the server sets a
 * cookie that says only that there is a session. So practice works as if there were no accounts.
 */
export class AccountStore {
  private readonly page: AccountPage;
  private readonly listeners = new Set<() => void>();
  private account: Account;
  private askedAt = -Infinity;
  /** The sign-in that `account` is about. The server gives each one a random number. */
  private session: string | null;
  private asking: Promise<void> | undefined;
  /** The server asked not to be asked before this time. */
  private notBefore = -Infinity;
  /** How many answers in a row asked to wait. */
  private limited = 0;
  private stopWaiting: (() => void) | undefined;
  private signOutTrouble: SignOutTrouble | null = null;
  /** How often the page asked by itself since signing out went wrong. */
  private tries = 0;
  /** Goes up with every change, so that an answer from before it is dropped. */
  private change = 0;

  constructor(page: AccountPage) {
    this.page = page;
    this.session = this.sessionNow();
    this.account = { kind: this.session === null ? 'signed-out' : 'loading' };
  }

  readonly getSnapshot = (): Account => this.account;

  /** `null` if nothing went wrong, or it no longer matters. */
  readonly getSignOutTrouble = (): SignOutTrouble | null => this.signOutTrouble;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /**
   * Looks again whether someone is signed in, which can have changed in another tab. Cheap enough
   * for every time the tab is shown. If it's another sign-in than before, perhaps of someone else,
   * nothing stays on the screen of the player who was here.
   */
  readonly look = async (): Promise<void> => {
    const session = this.sessionNow();
    if (session !== this.session) {
      this.session = session;
      this.asking = undefined;
      this.signOutTrouble = null;
      this.set({ kind: session === null ? 'signed-out' : 'loading' });
    }
    if (session === null) return;
    const isKnown = this.account.kind === 'signed-in' && this.signOutTrouble !== 'unknown';
    if (!isKnown || this.page.now() - this.askedAt >= FRESH_TIME) {
      // It looks again by itself then.
      if (this.page.now() < this.notBefore) return;
      // The first look and the browser's own events come together.
      const asking = (this.asking ??= this.ask().finally(() => {
        if (this.asking !== asking) return;
        this.asking = undefined;
        this.keepAsking();
      }));
      await asking;
      // A newer request can have taken its place, and only that one's answer counts.
      await this.asking;
    }
  };

  /**
   * The same, but it always asks the server: something else it said doesn't fit what is known. An
   * answer that is still on its way can be from before that, so it doesn't count.
   */
  readonly lookAgain = (): Promise<void> => {
    this.askedAt = -Infinity;
    this.asking = undefined;
    this.change += 1;
    return this.look();
  };

  /**
   * Remembers the sign-in that is on the screen. What it returns says whether the browser still has
   * that one. It reads the cookie, so it's right even before anything told this tab. Whatever is
   * sent or shown for a player has to ask it first, and again when the answer comes.
   */
  readonly hold = (): (() => boolean) => {
    const { session } = this;
    return () => this.sessionNow() === session;
  };

  /** Returns whether it worked. If not, `getSignOutTrouble` says what is known. */
  readonly signOut = async (): Promise<boolean> => {
    if (this.signOutTrouble === 'failed') this.setSignOutTrouble(null);
    this.tries = 0;
    const isStill = this.hold();
    // Never signs out someone who isn't on the screen.
    const response = isStill() ? await this.send('/api/auth/sign-out', { method: 'POST' }) : null;
    // The player who was here is gone, either way.
    if (!isStill()) {
      void this.look();
      return true;
    }
    // Nothing else is the API's own answer that it worked, such as the page of a proxy.
    if (response?.status !== 204) {
      // A refusal, such as after too many requests, comes before anything is done. In any other case
      // it can have worked all the same, now or later, such as when only the answer got lost.
      const isRefused = response && response.status >= 400 && response.status < 500;
      if (!isRefused) this.setSignOutTrouble('unknown');
      else if (!this.signOutTrouble) this.setSignOutTrouble('failed');
      this.keepAsking();
      // Unless the server asked not to be asked yet, this comes first.
      if (!isRefused) void this.lookAgain();
      return false;
    }
    this.end({ kind: 'signed-out' });
    return true;
  };

  /** The name is for the sign-in that `isStill` is about, if it was typed a while ago. */
  readonly setName = async (name: string, isStill = this.hold()): Promise<NameResult> => {
    if (!isStill()) {
      void this.look();
      return this.sessionNow() === null ? 'signed-out' : 'other-player';
    }
    const response = await this.send('/api/me/name', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name }),
    });
    try {
      const me = response?.ok ? await readMe(response) : null;
      const refusal = response && !me ? await readRefusal(response) : null;
      if (!isStill()) {
        void this.look();
        return refusal === 'signed-out' ? refusal : 'other-player';
      }
      if (me) {
        this.set({ kind: 'signed-in', me });
        return 'saved';
      }
      if (refusal === 'signed-out') this.end({ kind: 'signed-out' });
      const known = [
        ...(['name-taken', 'name-reserved', 'invalid-request'] as const),
        ...(['rate-limited', 'signed-out'] as const),
      ];
      return known.find((code) => code === refusal) ?? 'failed';
    } catch {
      if (isStill()) return 'failed';
      void this.look();
      return 'other-player';
    }
  };

  private setSignOutTrouble(trouble: SignOutTrouble | null): void {
    if (trouble === this.signOutTrouble) return;
    this.signOutTrouble = trouble;
    for (const listener of this.listeners) listener();
  }

  /**
   * Asks again after a pause, for as long as it isn't known whether signing out worked. On a shared
   * computer, the name and the message have to go by themselves once it did. A hidden tab asks
   * nothing until it's shown, and that time doesn't count.
   */
  private keepAsking(): void {
    if (this.signOutTrouble !== 'unknown' || this.tries >= MAX_TRIES) return;
    const growing = Math.min(FIRST_PAUSE * 2 ** this.tries, LONGEST_PAUSE);
    const pause = Math.max(
      growing * (1 + this.page.random() / 2),
      this.notBefore - this.page.now(),
    );
    this.stopWaiting?.();
    this.stopWaiting = this.page.wait(pause, () => {
      if (this.page.isHidden()) {
        this.keepAsking();
        return;
      }
      this.tries += 1;
      void this.look();
    });
  }

  private sessionNow(): string | null {
    const cookie = this.page.cookies().split('; ');
    return cookie.find((one) => one.startsWith(`${HINT}=`))?.slice(HINT.length + 1) || null;
  }

  /**
   * The server said that the sign-in on the screen is over. Call it right after `hold` said that the
   * browser still has that one: it takes away the cookie that says that someone is signed in. The
   * server can't do that, because its answer would do the same to a newer sign-in that came first.
   */
  private end(account: Extract<Account, { kind: 'signed-out' }>): void {
    this.page.setCookie(`${HINT}=; Max-Age=0; Path=/; SameSite=Lax`);
    // Also if the browser kept the cookie, so that it isn't taken for a new sign-in.
    this.session = this.sessionNow();
    this.signOutTrouble = null;
    this.set(account);
  }

  private async ask(): Promise<void> {
    this.stopWaiting?.();
    // While the server asks to wait, that stays on the screen.
    const isLimited = this.account.kind === 'unavailable' && this.account.retryAfter !== undefined;
    if (this.account.kind !== 'signed-in' && !isLimited) this.set({ kind: 'loading' });
    const { change } = this;
    const isStill = this.hold();
    this.askedAt = this.page.now();
    const account = await this.whoIsSignedIn();
    this.waitAsAsked(account);
    // Signed out or changed the name in the meantime.
    if (change !== this.change) return;
    // It can be about someone who isn't signed in any more.
    if (!isStill()) return this.look();
    // Nothing says that the session ended, so what the player sees can stay.
    if (account.kind === 'unavailable' && this.account.kind === 'signed-in') {
      this.askedAt = -Infinity;
      return;
    }
    if (account.kind === 'signed-out') this.end(account);
    else this.set(account);
  }

  /** An answer about an earlier sign-in counts too: it's the same browser that asks too often. */
  private waitAsAsked(account: Account): void {
    if (account.kind !== 'unavailable' || account.retryAfter === undefined) {
      this.limited = 0;
      return;
    }
    this.notBefore = this.page.now() + askedPause(account.retryAfter);
    const pause = pauseAfter(this.limited, account.retryAfter, this.page.isHidden());
    this.limited += 1;
    this.stopWaiting?.();
    this.stopWaiting = this.page.wait(pause, () => void this.look());
  }

  private async whoIsSignedIn(): Promise<Account> {
    const response = await this.send('/api/me');
    try {
      if (response?.ok) return { kind: 'signed-in', me: await readMe(response) };
      // It's only asked about a browser that has a sign-in. Without these words, the answer isn't
      // the API's, such as a proxy's own 401, and says nothing about the session.
      if (response?.status === 401 && (await readRefusal(response)) === 'signed-out') {
        return { kind: 'signed-out', hasExpired: true };
      }
    } catch {
      // Not an answer that this version knows, or the download failed.
    }
    const retryAfter = retryAfterOf(response);
    return { kind: 'unavailable', ...(retryAfter !== undefined && { retryAfter }) };
  }

  private async send(path: string, init: RequestInit = {}): Promise<Response | null> {
    try {
      return await this.page.fetch(path, { ...init, signal: AbortSignal.timeout(TIMEOUT) });
    } catch {
      return null;
    }
  }

  private set(account: Account): void {
    this.change += 1;
    const { account: last } = this;
    if (account.kind === last.kind && account.kind !== 'signed-in') {
      if (account.kind !== 'unavailable' || last.kind !== 'unavailable') return;
      if (account.retryAfter === last.retryAfter) return;
    }
    this.account = account;
    for (const listener of this.listeners) listener();
  }
}
