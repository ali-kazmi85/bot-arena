import type { ApiErrorCode, Me } from '@bot-arena/contracts';

export type Account =
  | { kind: 'signed-out' }
  /** The server hasn't said yet who is signed in. */
  | { kind: 'loading' }
  | { kind: 'signed-in'; me: Me }
  /** Someone may be signed in, but the server can't be reached or can't say. */
  | { kind: 'unavailable' };

/** `failed` is anything that trying again could solve. */
export type NameResult =
  'saved' | 'name-taken' | 'name-reserved' | 'invalid-request' | 'signed-out' | 'failed';

/** What the store needs from the browser. */
export interface AccountPage {
  /** Rejects if there is no answer. */
  fetch: (path: string, init?: RequestInit) => Promise<Response>;
  /** Everything a page can read of its cookies. */
  cookies: () => string;
  now: () => number;
}

/** After this many milliseconds, coming back to the tab asks the server again. */
export const FRESH_TIME = 60_000;
/** How long the server can take, in milliseconds. */
const TIMEOUT = 15_000;

/** Only for signed-in players, so that visitors don't download the contracts for the header. */
const readMe = async (response: Response): Promise<Me> => {
  const { meSchema } = await import('@bot-arena/contracts');
  return meSchema.parse(await response.json());
};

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
  private session: string | null = null;
  private asking: Promise<void> | undefined;
  /** Goes up with every change, so that an answer from before it is dropped. */
  private change = 0;

  constructor(page: AccountPage) {
    this.page = page;
    this.account = { kind: this.sessionNow() === null ? 'signed-out' : 'loading' };
  }

  readonly getSnapshot = (): Account => this.account;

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
      this.set({ kind: session === null ? 'signed-out' : 'loading' });
    }
    if (session === null) return;
    if (this.account.kind !== 'signed-in' || this.page.now() - this.askedAt >= FRESH_TIME) {
      // The first look and the browser's own events come together.
      const asking = (this.asking ??= this.ask().finally(() => {
        if (this.asking === asking) this.asking = undefined;
      }));
      await asking;
    }
  };

  /** The same, but it always asks the server: something else it said doesn't fit what is known. */
  readonly lookAgain = (): Promise<void> => {
    this.askedAt = -Infinity;
    return this.look();
  };

  /** Returns whether it worked. If not, the player is still signed in. */
  readonly signOut = async (): Promise<boolean> => {
    const response = await this.send('/api/auth/sign-out', { method: 'POST' });
    if (!response?.ok) return false;
    this.set({ kind: 'signed-out' });
    return true;
  };

  readonly setName = async (name: string): Promise<NameResult> => {
    const response = await this.send('/api/me/name', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name }),
    });
    if (!response) return 'failed';
    try {
      if (response.ok) {
        const me = await readMe(response);
        this.set({ kind: 'signed-in', me });
        return 'saved';
      }
      const { error } = (await response.json()) as { error: ApiErrorCode };
      if (error === 'signed-out') this.set({ kind: 'signed-out' });
      const known = ['name-taken', 'name-reserved', 'invalid-request', 'signed-out'] as const;
      return known.find((code) => code === error) ?? 'failed';
    } catch {
      return 'failed';
    }
  };

  private sessionNow(): string | null {
    return /(?:^|; )bot-arena-signed-in=([^;]+)/.exec(this.page.cookies())?.[1] ?? null;
  }

  private async ask(): Promise<void> {
    if (this.account.kind !== 'signed-in') this.set({ kind: 'loading' });
    const { change } = this;
    this.askedAt = this.page.now();
    const account = await this.whoIsSignedIn();
    // Signed out or changed the name in the meantime.
    if (change !== this.change) return;
    // Nothing says that the session ended, so what the player sees can stay.
    if (account.kind === 'unavailable' && this.account.kind === 'signed-in') {
      this.askedAt = -Infinity;
      return;
    }
    this.set(account);
  }

  private async whoIsSignedIn(): Promise<Account> {
    const response = await this.send('/api/me');
    if (response?.status === 401) return { kind: 'signed-out' };
    try {
      if (response?.ok) return { kind: 'signed-in', me: await readMe(response) };
    } catch {
      // Not an answer that this version knows, or the download failed.
    }
    return { kind: 'unavailable' };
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
    if (account.kind === this.account.kind && account.kind !== 'signed-in') return;
    this.account = account;
    for (const listener of this.listeners) listener();
  }
}
