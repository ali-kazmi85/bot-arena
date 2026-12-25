import { createHmac, randomUUID } from 'node:crypto';
import type { Context } from 'hono';
import { deleteCookie, getCookie, getSignedCookie, setCookie, setSignedCookie } from 'hono/cookie';
import type { CookieOptions } from 'hono/utils/cookie';
import { z } from 'zod';
import type { Checks } from './provider.ts';
import { pageSchema } from './returnTo.ts';
import { isThisMachine } from './settings.ts';

const SESSION = 'bot-arena-session';
/**
 * Has no secret. It tells the page whether asking who is signed in makes sense. Its value is a new
 * random one for each sign-in, so that every tab notices when the player can be someone else. The
 * page removes it once it hears that the session is over, unless a newer sign-in has replaced it.
 */
const HINT = 'bot-arena-signed-in';
/** One for each sign-in that is under way, so that two tabs don't get in each other's way. */
const PENDING = 'bot-arena-sign-in-';

/** How many sign-ins one browser can have under way. The oldest ones make room. */
const MAX_PENDING = 4;
/** How long a player can take at Google, in seconds. Enough to find a phone for a second step. */
export const SIGN_IN_TIME = 15 * 60;

/**
 * Whether the browser has a session as far as it knows. For a site that can't check it, and doesn't
 * know its own address either, so it looks for both names that the cookie can have.
 */
export const mayHaveSession = (c: Context): boolean =>
  ['', '__Host-'].some((prefix) => getCookie(c, prefix + SESSION));

const pendingSchema = z.strictObject({
  state: z.string(),
  nonce: z.string(),
  verifier: z.string(),
  returnTo: pageSchema,
  startedAt: z.int(),
});
export type Pending = Checks & { returnTo: string };

export interface Cookies {
  session: (c: Context) => string | undefined;
  /**
   * Whether the browser has a session that can't be checked, because `siteUrl` is this machine's
   * and the site is a public one with HTTPS. Its cookies have another name then. On this machine,
   * such a cookie is only left over from trying out a build.
   */
  hasUnknownSession: (c: Context) => boolean;
  /**
   * There is no way to take it back. An answer about a session that ended can arrive after a newer
   * sign-in, and the browser would remove the new cookies, because it only goes by their names. The
   * token of a session that ended is worth nothing, and the next sign-in replaces it.
   */
  setSession: (c: Context, token: string, seconds: number) => void;
  /** Remembers a sign-in in this browser, until it comes back from Google. */
  setPending: (c: Context, pending: Pending, now: Date) => Promise<void>;
  /**
   * What was remembered, and tells the browser to forget it. Nothing if it was changed, is too old
   * or was never here. A copy of the cookie would still be accepted: that a sign-in can't be
   * repeated with one is up to Google, which accepts each code only once.
   */
  takePending: (c: Context, state: string, now: Date) => Promise<Pending | undefined>;
}

/**
 * All cookies of the API. `Lax`, because the browser must send them when it comes back from Google,
 * which is another site. It doesn't send them with another site's POST or PUT.
 */
export function createCookies(siteUrl: string, clientSecret: string): Cookies {
  const secure = siteUrl.startsWith('https:');
  const shared = { path: '/', secure, sameSite: 'Lax' } satisfies CookieOptions;
  // The browser accepts a `__Host-` cookie only with `Secure` and from this very host, so nothing
  // on a neighbouring one can plant it. Without HTTPS, as on localhost, it accepts none.
  const prefix = secure ? '__Host-' : '';
  const hidden = { ...shared, httpOnly: true };
  // A key of its own, so that a signature says nothing about the secret that Google knows.
  const key = createHmac('sha256', clientSecret).update('bot-arena sign-in cookie').digest('hex');

  return {
    session: (c) => getCookie(c, prefix + SESSION),
    hasUnknownSession: (c) =>
      !secure && !isThisMachine(new URL(c.req.url).hostname) && !!getCookie(c, `__Host-${SESSION}`),
    setSession(c, token, seconds) {
      setCookie(c, prefix + SESSION, token, { ...hidden, maxAge: seconds });
      setCookie(c, HINT, randomUUID(), { ...shared, maxAge: seconds });
    },
    async setPending(c, pending, now) {
      // Browsers send the oldest first.
      const others = Object.keys(getCookie(c)).filter((name) => name.startsWith(prefix + PENDING));
      for (const name of others.slice(0, 1 - MAX_PENDING)) deleteCookie(c, name, hidden);
      const value = JSON.stringify({ ...pending, startedAt: now.getTime() });
      await setSignedCookie(
        c,
        prefix + PENDING + pending.state,
        Buffer.from(value).toString('base64url'),
        key,
        { ...hidden, maxAge: SIGN_IN_TIME },
      );
    },
    async takePending(c, state, now) {
      if (!/^[\w-]{1,100}$/.test(state)) return undefined;
      const name = prefix + PENDING + state;
      if (getCookie(c, name) === undefined) return undefined;
      // The signature covers the name too, so this can't be another sign-in's.
      const value = await getSignedCookie(c, key, name);
      deleteCookie(c, name, hidden);
      if (!value) return undefined;
      const { startedAt, ...pending } = pendingSchema.parse(
        JSON.parse(Buffer.from(value, 'base64url').toString()),
      );
      const age = now.getTime() - startedAt;
      return age < SIGN_IN_TIME * 1000 ? pending : undefined;
    },
  };
}
