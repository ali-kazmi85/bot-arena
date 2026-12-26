import {
  apiErrors,
  endpoints,
  matchSchema,
  type ApiError,
  type Endpoint,
  type EndpointName,
} from '@bot-arena/contracts';
import { z } from 'zod';
import { retryAfterOf } from '../retryAfter.ts';

/**
 * A match with whatever came as its log. `openReplay` checks that, and can say what is wrong with it.
 * Here it would only be an answer that makes no sense.
 */
const watchedSchema = matchSchema.extend({ log: z.unknown() });
export type WatchedMatch = z.infer<typeof watchedSchema>;

type Value<Name extends EndpointName> = Name extends 'getMatch'
  ? WatchedMatch
  : z.infer<(typeof endpoints)[Name]['response']['body']>;
type Codes<Name extends EndpointName> = (typeof endpoints)[Name]['errors'][number];

/** Nothing that makes sense came back: no network, a timeout, or something other than our API. */
export type NoAnswer = { error: 'no-answer' };
export type Refusal<Name extends EndpointName> = (
  Extract<ApiError, { error: Codes<Name> }> | NoAnswer
) & {
  /** How long the server asks to wait, in seconds. */
  retryAfter?: number;
};
export type Answer<Name extends EndpointName> =
  { value: Value<Name>; refusal?: never } | { value?: never; refusal: Refusal<Name> };

/** The endpoints that the ranked screens use. */
type Used =
  | 'getMe'
  | 'submitVersion'
  | 'getVersion'
  | 'retryRanking'
  | 'listMatches'
  | 'getMatch'
  | 'getTrace'
  | 'getLeaderboard';
export type Ask = <Name extends Used>(
  name: Name,
  request?: {
    id?: string;
    query?: Record<string, string>;
    body?: unknown;
    signal?: AbortSignal;
  },
) => Promise<Answer<Name>>;

/** How long the server can take, in milliseconds. It gives up on its database after 10 seconds. */
const TIMEOUT = 15_000;

/** Asks the API, and checks the answer against the contract. It never throws. */
export const createAsk =
  (fetch: (path: string, init: RequestInit) => Promise<Response>): Ask =>
  async (name, { id, query, body, signal } = {}) => {
    const { method, path, response, errors } = endpoints[name];
    const { headers }: Endpoint = endpoints[name];
    const none = { refusal: { error: 'no-answer' } } as const;
    const timeout = AbortSignal.timeout(TIMEOUT);
    try {
      const address = path.replace(':id', encodeURIComponent(id ?? ''));
      const search = query ? `?${new URLSearchParams(query)}` : '';
      const answer = await fetch(address + search, {
        method,
        headers: { ...headers, ...(body !== undefined && { 'content-type': 'application/json' }) },
        ...(body !== undefined && { body: JSON.stringify(body) }),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      const json: unknown = await answer.json();
      if (answer.status === response.status) {
        const body = name === 'getMatch' ? watchedSchema : response.body;
        const read = body.safeParse(json);
        return read.success ? { value: read.data as Value<typeof name> } : none;
      }
      for (const code of errors) {
        const { status, body: schema } = apiErrors[code];
        const read = status === answer.status ? schema.safeParse(json) : undefined;
        if (!read?.success) continue;
        const retryAfter = retryAfterOf(answer);
        const wait = retryAfter === undefined ? {} : { retryAfter };
        return { refusal: { ...read.data, ...wait } as Refusal<typeof name> };
      }
      return none;
    } catch {
      return none;
    }
  };

export const ask = createAsk((path, init) => window.fetch(path, init));
