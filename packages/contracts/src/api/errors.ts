import { z } from 'zod';
import { MAX_LEVELS, MAX_NODES } from '../ast.ts';
import { idSchema, timestampSchema } from './fields.ts';

/** The largest request body, in bytes. The largest valid submission is under half of this. */
export const MAX_BODY_BYTES = 64 * 1024;

export const MAX_ISSUES = 10;
/** As deep as a problem in a script can be: 4 steps for each level, and 4 around them. */
const MAX_PATH = 4 * MAX_LEVELS + 4;

/** Every field a request can have. Naming them keeps the request's own text out of an error. */
export const requestFieldSchema = z.enum([
  'id',
  'player',
  'before',
  'bot',
  'page',
  'pageSize',
  'returnTo',
  'name',
  'botName',
  'script',
  'astVersion',
  'body',
  'type',
  'direction',
  'count',
  'branches',
  'condition',
  'sensor',
  'value',
  'else',
]);

export const requestPartSchema = z.enum(['params', 'query', 'body']);
export type RequestPart = z.infer<typeof requestPartSchema>;

const issueSchema = z.strictObject({
  part: requestPartSchema,
  /** Field names and list positions. Empty for the whole part. */
  path: z.array(z.union([requestFieldSchema, z.int().min(0).max(MAX_NODES)])).max(MAX_PATH),
  /** `unexpected-field`: the object at `path` has a field the contract doesn't. */
  problem: z.enum(['invalid', 'unexpected-field']),
});

const error = <Code extends string, Details extends z.ZodRawShape>(
  status: number,
  code: Code,
  details: Details,
) => ({ status, body: z.strictObject({ error: z.literal(code), ...details }) });

/**
 * Every error, by its code. An error is a code and typed details, never a message: the page
 * chooses the words, and nothing from a request or a library reaches the response.
 */
export const apiErrors = {
  /** The body isn't JSON, or isn't sent as `application/json`. */
  'invalid-json': error(400, 'invalid-json', {}),
  'invalid-request': error(400, 'invalid-request', {
    issues: z.array(issueSchema).min(1).max(MAX_ISSUES),
  }),
  /** Over `MAX_NODES` or `MAX_LEVELS`. Has what `measureProgram` counted. */
  'script-over-limit': error(400, 'script-over-limit', {
    nodes: z.int().min(0),
    levels: z.int().min(0),
  }),
  /** There is no session, or it has expired. */
  'signed-out': error(401, 'signed-out', {}),
  /** Another site sent a request that changes data. */
  'cross-site': error(403, 'cross-site', {}),
  /** The trace asked for is another player's. */
  'not-your-bot': error(403, 'not-your-bot', {}),
  /** Also another player's version, so that nobody can learn whether it exists. */
  'not-found': error(404, 'not-found', {}),
  'name-taken': error(409, 'name-taken', {}),
  /** The name is a built-in bot's. */
  'name-reserved': error(409, 'name-reserved', {}),
  /** The player must choose a display name before they submit. */
  'name-required': error(409, 'name-required', {}),
  /** The player's version `versionId` is still being ranked. */
  'ranking-in-progress': error(409, 'ranking-in-progress', { versionId: idSchema }),
  /** Only the active version can be ranked again, and only after its run failed. */
  'not-retryable': error(409, 'not-retryable', {}),
  /** Over `MAX_BODY_BYTES`. */
  'body-too-large': error(413, 'body-too-large', {}),
  /** `MAX_VERSIONS_PER_DAY` were accepted today. `resetsAt` is the next midnight, UTC. */
  'daily-limit': error(429, 'daily-limit', { resetsAt: timestampSchema }),
  /** Too many requests in a short time. A `Retry-After` header says how long to wait. */
  'rate-limited': error(429, 'rate-limited', {}),
  internal: error(500, 'internal', {}),
  /** Rerunning the match didn't give the log that was stored (ADR-006). */
  'replay-mismatch': error(500, 'replay-mismatch', {}),
};
export type ApiErrorCode = keyof typeof apiErrors;
export type ApiError = z.infer<(typeof apiErrors)[ApiErrorCode]['body']>;

/**
 * Turns a failed check into the error to send. It keeps the first `MAX_ISSUES` problems and drops
 * Zod's messages, which repeat what was sent and can be larger than the request.
 */
export function invalidRequest(part: RequestPart, { issues }: z.ZodError) {
  return apiErrors['invalid-request'].body.parse({
    error: 'invalid-request',
    issues: issues.slice(0, MAX_ISSUES).map(({ code, path }) => ({
      part,
      path,
      problem: code === 'unrecognized_keys' ? 'unexpected-field' : 'invalid',
    })),
  });
}
