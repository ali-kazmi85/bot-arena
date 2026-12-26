import { z } from 'zod';
import type { ApiErrorCode } from './errors.ts';
import { idSchema } from './fields.ts';
import { leaderboardQuerySchema, leaderboardSchema, RECORD_HEADER } from './leaderboard.ts';
import {
  matchesQuerySchema,
  matchListSchema,
  matchSchema,
  matchTraceSchema,
  traceQuerySchema,
} from './matches.ts';
import { meSchema, setNameRequestSchema } from './me.ts';
import { signInCallbackQuerySchema, signInQuerySchema } from './sign-in.ts';
import { submitRequestSchema, versionSchema } from './versions.ts';

/**
 * Who gets an endpoint's successful response:
 * - `public`: everyone.
 * - `signed-in`: any signed-in player.
 * - `owner`: only the player it belongs to.
 * - `owner-or-built-in`: the same, but what belongs to a built-in bot is for everyone (ADR-009).
 */
export type Access = 'public' | 'signed-in' | 'owner' | 'owner-or-built-in';

export interface Endpoint {
  method: 'GET' | 'POST' | 'PUT';
  /** `:id` stands for the `id` in `params`. */
  path: `/api/${string}`;
  access: Access;
  params?: z.ZodType;
  query?: z.ZodType;
  body?: z.ZodType;
  /** What the page sends to get newer fields. A request without them is right too. */
  headers?: Readonly<Record<string, string>>;
  /** The body is `null` if the response has none. */
  response: { status: number; body: z.ZodType };
  errors: readonly ApiErrorCode[];
}

const params = z.strictObject({ id: idSchema });
const noBody = z.null();
/** What any endpoint can answer, apart from the two that redirect. */
const anyErrors = ['rate-limited', 'internal'] as const;
const bodyErrors = ['invalid-json', 'body-too-large', 'invalid-request'] as const;

export const endpoints = {
  /**
   * Sends the browser to Google. This is a page load too, so if it can't, it sends the browser to
   * `returnTo` with `SIGN_IN_ERROR_PARAM` set. Only a refused `returnTo` gets an error body.
   */
  signIn: {
    method: 'GET',
    path: '/api/auth/sign-in/google',
    access: 'public',
    query: signInQuerySchema,
    response: { status: 302, body: noBody },
    errors: ['invalid-request'],
  },
  /**
   * Google sends the browser here, and it goes on to `returnTo`. Nobody reads an error body here,
   * so every failure also goes there, with `SIGN_IN_ERROR_PARAM` set.
   */
  signInCallback: {
    method: 'GET',
    path: '/api/auth/callback/google',
    access: 'public',
    query: signInCallbackQuerySchema,
    response: { status: 302, body: noBody },
    errors: [],
  },
  /** Also succeeds when nobody is signed in. */
  signOut: {
    method: 'POST',
    path: '/api/auth/sign-out',
    access: 'public',
    response: { status: 204, body: noBody },
    errors: ['cross-site', ...anyErrors],
  },
  getMe: {
    method: 'GET',
    path: '/api/me',
    access: 'signed-in',
    response: { status: 200, body: meSchema },
    errors: ['signed-out', ...anyErrors],
  },
  setName: {
    method: 'PUT',
    path: '/api/me/name',
    access: 'signed-in',
    body: setNameRequestSchema,
    response: { status: 200, body: meSchema },
    errors: [
      ...bodyErrors,
      'signed-out',
      'cross-site',
      'name-taken',
      'name-reserved',
      ...anyErrors,
    ],
  },
  /** Locks the version and starts ranking it. */
  submitVersion: {
    method: 'POST',
    path: '/api/versions',
    access: 'signed-in',
    body: submitRequestSchema,
    response: { status: 201, body: versionSchema },
    errors: [
      ...bodyErrors,
      'script-over-limit',
      'signed-out',
      'cross-site',
      'name-required',
      'ranking-in-progress',
      'daily-limit',
      ...anyErrors,
    ],
  },
  getVersion: {
    method: 'GET',
    path: '/api/versions/:id',
    access: 'owner',
    params,
    response: { status: 200, body: versionSchema },
    errors: ['invalid-request', 'signed-out', 'not-found', ...anyErrors],
  },
  /** Picks a failed run up where it stopped. It doesn't count towards the daily limit. */
  retryRanking: {
    method: 'POST',
    path: '/api/versions/:id/retry',
    access: 'owner',
    params,
    response: { status: 200, body: versionSchema },
    errors: [
      'invalid-request',
      'signed-out',
      'cross-site',
      'not-found',
      'not-retryable',
      ...anyErrors,
    ],
  },
  listMatches: {
    method: 'GET',
    path: '/api/matches',
    access: 'public',
    query: matchesQuerySchema,
    response: { status: 200, body: matchListSchema },
    errors: ['invalid-request', ...anyErrors],
  },
  getMatch: {
    method: 'GET',
    path: '/api/matches/:id',
    access: 'public',
    params,
    response: { status: 200, body: matchSchema },
    errors: ['invalid-request', 'not-found', 'replay-mismatch', ...anyErrors],
  },
  getTrace: {
    method: 'GET',
    path: '/api/matches/:id/trace',
    access: 'owner-or-built-in',
    params,
    query: traceQuerySchema,
    response: { status: 200, body: matchTraceSchema },
    errors: [
      'invalid-request',
      'signed-out',
      'not-your-bot',
      'not-found',
      'replay-mismatch',
      ...anyErrors,
    ],
  },
  getLeaderboard: {
    method: 'GET',
    path: '/api/leaderboard',
    access: 'public',
    query: leaderboardQuerySchema,
    headers: { [RECORD_HEADER.name]: RECORD_HEADER.value },
    response: { status: 200, body: leaderboardSchema },
    errors: ['invalid-request', ...anyErrors],
  },
} as const satisfies Record<string, Endpoint>;
export type EndpointName = keyof typeof endpoints;
