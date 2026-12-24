import {
  endpoints,
  MAX_LEVELS,
  MAX_NODES,
  measureProgram,
  submitRequestSchema,
} from '@bot-arena/contracts';
import type { SubmitRequest } from '@bot-arena/contracts';
import type { Context, Hono, MiddlewareHandler } from 'hono';
import type { Database } from '../database/client.ts';
import { check, limitBody, readJson, sendError } from '../http.ts';
import type { Read } from '../http.ts';
import { createRateLimit } from '../rateLimit.ts';
import type { SignedIn } from '../signIn/index.ts';
import { readVersion } from './read.ts';
import { retry } from './retry.ts';
import { submit } from './submit.ts';

/** How often a player can try to submit or retry, in a minute. Refused tries count too. */
const MAX_TRIES = 30;

/**
 * Adds submitting a version, reading one's own and retrying its ranking. A submission is refused for
 * the first of these: another site, no session, too many tries, a body that is too large, isn't
 * JSON, has a script over the limits or anything else the contract doesn't allow, and then what
 * `submit` checks.
 *
 * `rank` starts ranking a version, or does nothing if someone is working on it. Reading a version
 * and being told that one is still being ranked call it too, so a run that was cut off goes on.
 */
export function addVersions(
  app: Hono,
  signedIn: MiddlewareHandler<SignedIn>,
  database: Pick<Database, 'db' | 'transaction'> | undefined,
  clock: () => Date,
  rank: (versionId: string) => void,
): void {
  const { path } = endpoints.submitVersion;
  if (!database) {
    // Nobody can be signed in, so this answers everything.
    const { getVersion, retryRanking } = endpoints;
    app.on(['GET', 'POST'], [path, getVersion.path, retryRanking.path], signedIn);
    return;
  }

  const limitTries = createRateLimit(MAX_TRIES, 60, clock);
  const brake: MiddlewareHandler<SignedIn> = async (c, next) =>
    limitTries(c, c.get('playerId')) ?? next();

  app.post(path, signedIn, brake, limitBody, async (c) => {
    const body = await readSubmission(c);
    if ('refusal' in body) return body.refusal;
    const result = await submit(database, c.get('playerId'), body.value);
    if ('refusal' in result) {
      const { refusal } = result;
      if (refusal.error === 'ranking-in-progress') rank(refusal.versionId);
      return sendError(c, refusal);
    }
    rank(result.version.id);
    return c.json(result.version, 201);
  });

  app.get(endpoints.getVersion.path, signedIn, async (c) => {
    const checked = readId(c);
    if ('refusal' in checked) return checked.refusal;
    const { id } = checked.value;
    const version = await readVersion(database.db, c.get('playerId'), id);
    if (!version) return sendError(c, { error: 'not-found' });
    if (version.ranking.status === 'ranking') rank(id);
    return c.json(version);
  });

  app.post(endpoints.retryRanking.path, signedIn, brake, async (c) => {
    const checked = readId(c);
    if ('refusal' in checked) return checked.refusal;
    const { id } = checked.value;
    const refusal = await retry(database, c.get('playerId'), id);
    if (refusal) return sendError(c, refusal);
    rank(id);
    const version = await readVersion(database.db, c.get('playerId'), id);
    return version ? c.json(version) : sendError(c, { error: 'not-found' });
  });
}

const readId = (c: Context) =>
  check(c, 'params', endpoints.getVersion.params, { id: c.req.param('id') });

/** The script is measured before anything that recurses gets to see it. */
async function readSubmission(c: Context): Promise<Read<SubmitRequest>> {
  const json = await readJson(c);
  if ('refusal' in json) return json;
  const { value } = json;
  const script = typeof value === 'object' && value && 'script' in value ? value.script : undefined;
  const { nodes, levels } = measureProgram(script);
  if (nodes > MAX_NODES || levels > MAX_LEVELS) {
    return { refusal: sendError(c, { error: 'script-over-limit', nodes, levels }) };
  }
  return check(c, 'body', submitRequestSchema, value);
}
