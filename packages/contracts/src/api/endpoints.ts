import { z } from 'zod';
import type { ApiErrorCode } from './errors.ts';
import { idSchema } from './fields.ts';
import { leaderboardQuerySchema, leaderboardSchema } from './leaderboard.ts';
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
  /** The body is `null` if the response has none. */
  response: { status: number; body: z.ZodType };
  errors: readonly ApiErrorCode[];
}

const params = z.strictObject({ id: idSchema });
const noBody = z.null();
const bodyErrors = ['invalid-json', 'body-too-large', 'invalid-request'] as const;

export const endpoints = {
  /** Sends the browser to Google. */
  signIn: {
    method: 'GET',
    path: '/api/auth/sign-in/google',
    access: 'public',
    query: signInQuerySchema,
    response: { status: 302, body: noBody },
    errors: ['invalid-request', 'internal'],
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
    errors: ['cross-site', 'internal'],
  },
  getMe: {
    method: 'GET',
    path: '/api/me',
    access: 'signed-in',
    response: { status: 200, body: meSchema },
    errors: ['signed-out', 'internal'],
  },
  setName: {
    method: 'PUT',
    path: '/api/me/name',
    access: 'signed-in',
    body: setNameRequestSchema,
    response: { status: 200, body: meSchema },
    errors: [...bodyErrors, 'signed-out', 'cross-site', 'name-taken', 'name-reserved', 'internal'],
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
      'internal',
    ],
  },
  getVersion: {
    method: 'GET',
    path: '/api/versions/:id',
    access: 'owner',
    params,
    response: { status: 200, body: versionSchema },
    errors: ['invalid-request', 'signed-out', 'not-found', 'internal'],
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
      'internal',
    ],
  },
  listMatches: {
    method: 'GET',
    path: '/api/matches',
    access: 'public',
    query: matchesQuerySchema,
    response: { status: 200, body: matchListSchema },
    errors: ['invalid-request', 'internal'],
  },
  getMatch: {
    method: 'GET',
    path: '/api/matches/:id',
    access: 'public',
    params,
    response: { status: 200, body: matchSchema },
    errors: ['invalid-request', 'not-found', 'replay-mismatch', 'internal'],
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
      'internal',
    ],
  },
  getLeaderboard: {
    method: 'GET',
    path: '/api/leaderboard',
    access: 'public',
    query: leaderboardQuerySchema,
    response: { status: 200, body: leaderboardSchema },
    errors: ['invalid-request', 'internal'],
  },
} as const satisfies Record<string, Endpoint>;
export type EndpointName = keyof typeof endpoints;
