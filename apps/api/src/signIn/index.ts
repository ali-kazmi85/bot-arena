import { endpoints, signInCallbackQuerySchema } from '@bot-arena/contracts';
import type { SignInError } from '@bot-arena/contracts';
import type { Context, Hono, MiddlewareHandler } from 'hono';
import type { Database } from '../database/client.ts';
import { codeOf } from '../errorCode.ts';
import { check, isFromHere, queryOf, sendError } from '../http.ts';
import { createCookies, mayHaveSession } from './cookies.ts';
import type { Pending } from './cookies.ts';
import { createProvider, SignInFailure } from './provider.ts';
import type { Issuer } from './provider.ts';
import { returnAddress, startQuerySchema } from './returnTo.ts';
import { endSession, findPlayerId, SESSION_TIME, startSession } from './sessions.ts';
import type { SignInSettings } from './settings.ts';

export interface SignInOptions extends SignInSettings {
  /** Google, unless this is a test or a developer's machine. No variable can change it. */
  issuer?: Issuer;
}

/** What an endpoint for signed-in players can read. */
export interface SignedIn {
  Variables: { playerId: string };
}

const reasonFor = (error: unknown) =>
  `${error instanceof SignInFailure ? 'at Google' : 'here'}: ${codeOf(error)}`;

const refused = (c: Context) => sendError(c, { error: 'signed-out' });

/**
 * Of a site without ranked play, where nobody can sign in. It can also be one whose settings are
 * wrong for a while. Sessions live on then, so nothing is said about one that can't be checked: a
 * page that hears "signed out" forgets the sign-in, and the player could no longer end the session.
 */
const unavailable: MiddlewareHandler<SignedIn> = (c) =>
  Promise.resolve(mayHaveSession(c) ? sendError(c, { error: 'internal' }) : refused(c));

/**
 * The answer to too many requests, for the two addresses that a browser opens as a page: back to the
 * game, with a message there, as for every sign-in that fails. Nothing for any other address.
 */
export function refuseSignIn(c: Context): Response | undefined {
  const { signIn, signInCallback } = endpoints;
  if (c.req.path === signInCallback.path) return c.redirect(returnAddress('/', 'failed'), 302);
  if (c.req.path !== signIn.path) return undefined;
  const { returnTo = '/' } = startQuerySchema.safeParse(queryOf(c)).data ?? {};
  return c.redirect(returnAddress(returnTo, 'failed'), 302);
}

/** Adds signing in and out, and returns what goes before every endpoint for signed-in players. */
export function addSignIn(
  app: Hono,
  options: SignInOptions | undefined,
  database: Pick<Database, 'db' | 'transaction'> | undefined,
  clock: () => Date,
): MiddlewareHandler<SignedIn> {
  const goBack = (c: Context, page = '/', error?: SignInError) =>
    c.redirect(returnAddress(page, error), 302);
  const fail = (c: Context, page: string | undefined, reason: string) => {
    console.error(`Sign-in: failed (${reason}).`);
    return goBack(c, page, 'failed');
  };

  if (!options || !database) {
    app.get(endpoints.signIn.path, (c) => {
      const query = check(c, 'query', startQuerySchema, queryOf(c));
      if ('refusal' in query) return query.refusal;
      return fail(c, query.value.returnTo, 'not configured');
    });
    app.get(endpoints.signInCallback.path, (c) => fail(c, undefined, 'not configured'));
    app.post(endpoints.signOut.path, (c) =>
      mayHaveSession(c) ? sendError(c, { error: 'internal' }) : c.body(null, 204),
    );
    return unavailable;
  }

  const { db } = database;
  const provider = createProvider(options, options.issuer);
  const cookies = createCookies(options.siteUrl, options.clientSecret);

  app.get(endpoints.signIn.path, async (c) => {
    const query = check(c, 'query', startQuerySchema, queryOf(c));
    if ('refusal' in query) return query.refusal;
    const { returnTo = '/' } = query.value;
    // Only this site's own button starts a sign-in, never a link or a picture on another one.
    if (!isFromHere(c, options.siteUrl)) return fail(c, returnTo, 'started elsewhere');
    try {
      const { url, checks } = await provider.start();
      await cookies.setPending(c, { ...checks, returnTo }, clock());
      return c.redirect(url, 302);
    } catch (error) {
      return fail(c, returnTo, reasonFor(error));
    }
  });

  app.get(endpoints.signInCallback.path, async (c) => {
    const query = signInCallbackQuerySchema.safeParse(queryOf(c));
    if (!query.success) return fail(c, undefined, 'unexpected answer');
    const { state, error: refusal } = query.data;
    let pending: Pending | undefined;
    try {
      pending = await cookies.takePending(c, state ?? '', clock());
      if (refusal === 'access_denied') return goBack(c, pending?.returnTo, 'cancelled');
      // Opened again, too late, in another browser, or never asked for.
      if (!pending) return fail(c, undefined, 'not under way here');
      const subject = await provider.finish(new URL(c.req.url).search, pending);
      const token = await startSession(database, subject, cookies.session(c), clock());
      cookies.setSession(c, token, SESSION_TIME);
      return goBack(c, pending.returnTo);
    } catch (error) {
      return fail(c, pending?.returnTo, reasonFor(error));
    }
  });

  app.post(endpoints.signOut.path, async (c) => {
    if (cookies.hasUnknownSession(c)) return sendError(c, { error: 'internal' });
    const token = cookies.session(c);
    if (token) await endSession(db, token);
    return c.body(null, 204);
  });

  return async (c, next) => {
    if (cookies.hasUnknownSession(c)) return sendError(c, { error: 'internal' });
    const token = cookies.session(c);
    const playerId = token && (await findPlayerId(db, token, clock()));
    if (!playerId) return refused(c);
    c.set('playerId', playerId);
    return next();
  };
}
