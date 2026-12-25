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
import { createRateLimit, sendRateLimited } from '../rateLimit.ts';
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
 * Reading a version, or being told that one is still being ranked, continues a run that was cut off.
 * While its worker is alive, neither does anything for the ranking, however often it's asked.
 */
export function addVersions(
  app: Hono,
  signedIn: MiddlewareHandler<SignedIn>,
  database: Pick<Database, 'db' | 'transaction'> | undefined,
  clock: () => Date,
  ranking: Record<'start' | 'resume', (versionId: string) => void>,
): void {
  const { path } = endpoints.submitVersion;
  if (!database) {
    // Nobody can be signed in, so this answers everything.
    const { getVersion, retryRanking } = endpoints;
    app.on(['GET', 'POST'], [path, getVersion.path, retryRanking.path], signedIn);
    return;
  }

  const limitTries = createRateLimit(MAX_TRIES, 60, clock);
  const brake: MiddlewareHandler<SignedIn> = async (c, next) => {
    const wait = limitTries(c.get('playerId'));
    return wait === undefined ? next() : sendRateLimited(c, wait);
  };

  app.post(path, signedIn, brake, limitBody, async (c) => {
    const body = await readSubmission(c);
    if ('refusal' in body) return body.refusal;
    const result = await submit(database, c.get('playerId'), body.value);
    if ('refusal' in result) {
      if (result.abandoned) ranking.resume(result.abandoned);
      return sendError(c, result.refusal);
    }
    ranking.start(result.version.id);
    return c.json(result.version, 201);
  });

  app.get(endpoints.getVersion.path, signedIn, async (c) => {
    const checked = readId(c);
    if ('refusal' in checked) return checked.refusal;
    const { id } = checked.value;
    const found = await readVersion(database.db, c.get('playerId'), id);
    if (!found) return sendError(c, { error: 'not-found' });
    if (found.abandoned) ranking.resume(id);
    return c.json(found.version);
  });

  app.post(endpoints.retryRanking.path, signedIn, brake, async (c) => {
    const checked = readId(c);
    if ('refusal' in checked) return checked.refusal;
    const { id } = checked.value;
    const refusal = await retry(database, c.get('playerId'), id);
    if (refusal) return sendError(c, refusal);
    ranking.start(id);
    const found = await readVersion(database.db, c.get('playerId'), id);
    return found ? c.json(found.version) : sendError(c, { error: 'not-found' });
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
