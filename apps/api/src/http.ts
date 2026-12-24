// What every endpoint needs, whatever it does.
import { apiErrors, invalidRequest, MAX_BODY_BYTES } from '@bot-arena/contracts';
import type { ApiError, ApiErrorCode, RequestPart } from '@bot-arena/contracts';
import type { Context, MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { z } from 'zod';

const statusOf = (code: ApiErrorCode) => apiErrors[code].status as ContentfulStatusCode;

export const sendError = (c: Context, error: ApiError) => c.json(error, statusOf(error.error));

const SAFE_METHODS = ['GET', 'HEAD', 'OPTIONS'];

/**
 * Refuses a request from another site that could change something. It's for the whole API, so a new
 * endpoint is protected too, as long as a GET never changes a player's data. (Reading
 * a version can continue its ranking, which the player asked for when they submitted it.)
 *
 * Every browser says where such a request comes from, in `Sec-Fetch-Site` or, before 2023, in
 * `Origin`, and a page can't change either. A program that sends neither isn't a browser, so it
 * has no cookies of a player to misuse.
 */
export const refuseCrossSite =
  (siteUrl: string | undefined): MiddlewareHandler =>
  async (c, next) => {
    if (SAFE_METHODS.includes(c.req.method) || isFromHere(c, siteUrl)) return next();
    return sendError(c, { error: 'cross-site' });
  };

export function isFromHere(c: Context, siteUrl: string | undefined): boolean {
  const site = c.req.header('sec-fetch-site');
  // `none` is a player who typed the address or opened a bookmark.
  if (site !== undefined) return site === 'same-origin' || site === 'none';
  const origin = c.req.header('origin');
  return origin === undefined || origin === (siteUrl ?? new URL(c.req.url).origin);
}

/** Nothing here may be kept by a browser or a proxy, unless an endpoint says otherwise. */
export const noStore: MiddlewareHandler = async (c, next) => {
  await next();
  if (!c.res.headers.has('cache-control')) c.header('Cache-Control', 'no-store');
};

/** The query, with a list for a parameter that is there twice, so that a schema refuses it. */
export const queryOf = (c: Context): Record<string, string | string[]> =>
  Object.fromEntries(
    Object.entries(c.req.queries()).map(([name, values = []]) => {
      const [first = ''] = values;
      return [name, values.length > 1 ? values : first];
    }),
  );

/** Refuses a body that is too large, before anything parses it. Goes before `readBody`. */
export const limitBody = bodyLimit({
  maxSize: MAX_BODY_BYTES,
  onError: (c) => sendError(c, { error: 'body-too-large' }),
});

export type Read<Value> = { value: Value } | { refusal: Response };

export async function readBody<Schema extends z.ZodType>(
  c: Context,
  schema: Schema,
): Promise<Read<z.infer<Schema>>> {
  const json = await readJson(c);
  return 'refusal' in json ? json : check(c, 'body', schema, json.value);
}

/** The body, which nothing has checked yet apart from its size. */
export async function readJson(c: Context): Promise<Read<unknown>> {
  try {
    const type = c.req.header('content-type') ?? '';
    if (!/^application\/json\s*(;|$)/i.test(type)) throw new Error();
    // Without `fatal`, bytes that aren't UTF-8 would be replaced, so we'd store what nobody sent.
    const text = new TextDecoder('utf-8', { fatal: true }).decode(await c.req.arrayBuffer());
    return { value: JSON.parse(text) as unknown };
  } catch {
    return { refusal: sendError(c, { error: 'invalid-json' }) };
  }
}

/** The value if it fits the schema, and otherwise the error to answer with. */
export function check<Schema extends z.ZodType>(
  c: Context,
  part: RequestPart,
  schema: Schema,
  value: unknown,
): Read<z.infer<Schema>> {
  const result = schema.safeParse(value);
  if (result.success) return { value: result.data };
  return { refusal: sendError(c, invalidRequest(part, result.error)) };
}
