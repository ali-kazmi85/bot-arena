import { apiErrors, endpoints, type ApiError, type EndpointName } from '@bot-arena/contracts';
import type { z } from 'zod';

type Value<Name extends EndpointName> = z.infer<(typeof endpoints)[Name]['response']['body']>;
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
  { value: Value<Name>; refusal?: never } | { refusal: Refusal<Name> };

/** The endpoints that the ranked screens use. */
type Used = 'getMe' | 'submitVersion' | 'getVersion' | 'retryRanking';
export type Ask = <Name extends Used>(
  name: Name,
  request?: { id?: string; body?: unknown; signal?: AbortSignal },
) => Promise<Answer<Name>>;

/** How long the server can take, in milliseconds. It gives up on its database after 10 seconds. */
const TIMEOUT = 15_000;

/** Asks the API, and checks the answer against the contract. It never throws. */
export const createAsk =
  (fetch: (path: string, init: RequestInit) => Promise<Response>): Ask =>
  async (name, { id, body, signal } = {}) => {
    const { method, path, response, errors } = endpoints[name];
    const none = { refusal: { error: 'no-answer' } } as const;
    const timeout = AbortSignal.timeout(TIMEOUT);
    try {
      const answer = await fetch(path.replace(':id', encodeURIComponent(id ?? '')), {
        method,
        ...(body !== undefined && {
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      const json: unknown = await answer.json();
      if (answer.status === response.status) {
        const read = response.body.safeParse(json);
        return read.success ? { value: read.data as Value<typeof name> } : none;
      }
      for (const code of errors) {
        const { status, body: schema } = apiErrors[code];
        const read = status === answer.status ? schema.safeParse(json) : undefined;
        if (!read?.success) continue;
        const retryAfter = Number(answer.headers.get('retry-after') ?? NaN);
        const wait = Number.isInteger(retryAfter) && retryAfter > 0 ? { retryAfter } : {};
        return { refusal: { ...read.data, ...wait } as Refusal<typeof name> };
      }
      return none;
    } catch {
      return none;
    }
  };

export const ask = createAsk((path, init) => window.fetch(path, init));
